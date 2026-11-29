// F3-2: who sees more people after an org chart change (the same question as D07 for a metadata chart), for charts that
// come from the ERP import instead of metadata. A chart change that widens anyone is held until an admin approves it.
import { hierarchyScope, type OrgChart } from './hierarchy';

export interface ChartWidening { user: string; gained: string[] }

const users = (chart: OrgChart) => new Set([...chart.units.flatMap(u => (u.headUserId ? [u.headUserId] : [])), ...chart.members.map(m => m.userId)]);

/** Each user of `head` who sees someone through the hierarchy they did not see in `base` (an absent base sees no one). */
export function chartWidenings(base: OrgChart | undefined, head: OrgChart): ChartWidening[] {
  const out: ChartWidening[] = [];
  for (const user of [...users(head)].sort()) {
    const before = new Set(base ? hierarchyScope(base, user).memberIds : []);
    const gained = hierarchyScope(head, user).memberIds.filter(id => !before.has(id));
    if (gained.length) out.push({ user, gained });
  }
  return out;
}
