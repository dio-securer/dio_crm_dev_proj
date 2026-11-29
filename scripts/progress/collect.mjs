// Builds the dashboard status from the repository as it is right now: roadmap file, git history, stage reports,
// guard-raises.json and the latest `pnpm crm verify` evidence. Every call reads everything again.
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileAt, mergedCommits, openBranches, recentCommits, resolveBase, workspace } from './git.mjs';
import { parseReport } from './reports.mjs';

const ROADMAP = 'docs/progress/roadmap.json';

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

function groupUnits(commits, merged) {
  const units = new Map();
  for (const commit of commits) {
    if (!commit.changeId) continue;
    const unit = units.get(commit.changeId) || { id: commit.changeId, count: 0, merged, last: commit };
    unit.count += 1;
    if (String(commit.date) > String(unit.last.date)) unit.last = commit;
    units.set(commit.changeId, unit);
  }
  return units;
}

function unitsByStage(mergedList, branches) {
  const all = groupUnits(mergedList, true);
  for (const branch of branches) {
    for (const [id, unit] of groupUnits(branch.commits, false)) {
      if (!all.has(id)) all.set(id, { ...unit, branch: branch.name });
      else if (!all.get(id).merged) all.get(id).count = Math.max(all.get(id).count, unit.count);
    }
  }
  const byStage = {};
  for (const unit of all.values()) {
    const stage = unit.id.split('-')[0];
    (byStage[stage] ||= []).push(unit);
  }
  for (const list of Object.values(byStage)) list.sort((a, b) => Number(a.id.split('-')[1]) - Number(b.id.split('-')[1]));
  return byStage;
}

async function stageReport(root, base, stage) {
  if (!stage.report) return { onBase: false, inTree: false, parsed: null };
  const onBase = await fileAt(root, base, stage.report);
  let inTree = null;
  try {
    inTree = await readFile(join(root, stage.report), 'utf8');
  } catch {
    inTree = null;
  }
  return { onBase: Boolean(onBase), inTree: Boolean(inTree), parsed: parseReport(onBase || inTree) };
}

function stageStatus(stage, report, units, decisions) {
  if (stage.closed || report.onBase) return 'done';
  const openNeeds = (stage.needs || []).filter(id => decisions.find(d => d.id === id && d.status !== 'decided'));
  if (units.length > 0) return report.inTree ? 'review' : 'in_progress';
  return openNeeds.length ? 'blocked' : 'waiting';
}

async function latestEvidence(root) {
  const dir = join(root, '.guard', 'evidence');
  let names = [];
  try {
    names = await readdir(dir);
  } catch {
    return null;
  }
  const found = [];
  for (const name of names) {
    const evidence = await readJson(join(dir, name, 'evidence.json'));
    if (evidence) found.push(evidence);
  }
  found.sort((a, b) => String(b.finishedAt).localeCompare(String(a.finishedAt)));
  const last = found[0];
  if (!last) return null;
  const pick = ({ verdict, commit, branch, dirty, startedAt, finishedAt, evidenceKind }) =>
    ({ verdict, commit, branch, dirty, startedAt, finishedAt, evidenceKind });
  const steps = (last.steps || []).map(step => ({ name: step.name || step.id, status: step.status, exitCode: step.exitCode }));
  return { ...pick(last), steps };
}

function cleanupDetail(prs, pending) {
  const pr = prs.find(x => x.fixes === 'guard-raises.json');
  const base = '병합된 선언을 지우지 않으면 모든 PR 의 보호 검사가 실패한다.';
  if (!pr || pending === 0) return base;
  return `${base} PR #${pr.number} ${pr.state === 'open' ? '에서 정리 중(승인 대기)' : '의 브랜치가 병합되었거나 닫힘'}`;
}

function trackPrs(roadmap, branches) {
  return (roadmap.pullRequests || []).map(pr => {
    const branch = branches.find(b => b.name === pr.branch);
    return { ...pr, state: branch ? 'open' : 'merged_or_closed', count: branch ? branch.count : 0, last: branch ? branch.last : null };
  });
}

function buildTasks(stages, decisions, raises, prs) {
  const tasks = [];
  for (const decision of decisions) {
    const done = decision.status === 'decided';
    tasks.push({ kind: 'decision', done, title: decision.question, detail: done ? decision.answer : `${decision.before} 전에 정해야 함`, ref: decision.id });
  }
  const pendingRaises = (raises?.raises || []).length;
  if (raises) {
    tasks.push({
      kind: 'cleanup', done: pendingRaises === 0, ref: 'guard-raises.json',
      title: `guard-raises.json 의 예외 선언 정리 (남은 선언 ${pendingRaises}건)`,
      detail: cleanupDetail(prs, pendingRaises),
    });
  }
  for (const stage of stages) {
    if (stage.status !== 'done') {
      tasks.push({ kind: 'stage', done: false, title: `${stage.id} ${stage.title}`, detail: stage.goal, ref: stage.id, status: stage.status });
    }
  }
  return tasks;
}

export async function collectStatus(root, { fetchState } = {}) {
  const roadmap = (await readJson(join(root, ROADMAP))) || { stages: [], decisions: [] };
  const base = await resolveBase(root, roadmap.baseRef);
  const [ws, mergedList, branches, recent, raises, evidence] = await Promise.all([
    workspace(root, base),
    mergedCommits(root, base),
    openBranches(root, base),
    recentCommits(root),
    readJson(join(root, 'guard-raises.json')),
    latestEvidence(root),
  ]);
  const decisions = roadmap.decisions || [];
  const units = unitsByStage(mergedList, branches);
  const prs = trackPrs(roadmap, branches);
  const tracked = branches.filter(b => b.commits.some(c => c.changeId));
  const stages = [];
  for (const stage of roadmap.stages || []) {
    const report = await stageReport(root, base, stage);
    const stageUnits = units[stage.id] || [];
    const status = stageStatus(stage, report, stageUnits, decisions);
    stages.push({ ...stage, status, units: stageUnits, report: report.parsed && { ...report.parsed, onBase: report.onBase } });
  }
  const next = stages.find(stage => stage.status !== 'done');
  if (next) next.isNext = true;
  const lastDone = [...stages].reverse().find(stage => stage.status === 'done' && stage.report);
  const reqUnits = units.REQ || [];
  return {
    generatedAt: new Date().toISOString(),
    roadmapFile: ROADMAP,
    workspace: ws,
    fetch: fetchState || null,
    stages,
    decisions,
    requests: reqUnits,
    tasks: buildTasks(stages, decisions, raises, prs),
    pullRequests: prs,
    otherBranchCount: branches.length - tracked.length,
    lastDoneReport: lastDone ? { id: lastDone.id, sections: lastDone.report.sections } : null,
    branches: tracked.map(({ commits, ...rest }) => ({ ...rest, commits: commits.slice(0, 5) })),
    recent,
    evidence,
  };
}
