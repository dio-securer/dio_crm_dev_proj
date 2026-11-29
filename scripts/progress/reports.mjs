// Pulls the "what is left" sections out of a stage report (docs/framework/stage-reports/Fn.md).

const SECTIONS = [
  { key: 'afterMerge', match: /병합 뒤 할 일/ },
  { key: 'handover', match: /다음 단계에 넘기는/ },
  { key: 'unverified', match: /확인하지 않은 것|아직 검사하지 않는 것/ },
  { key: 'limits', match: /알려진 (한계|문제)/ },
];

function clean(line) {
  return line.replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
}

/** Returns { title, sections: { key: [line, …] } }. Bullets are kept; a section without bullets keeps its paragraph lines. */
export function parseReport(markdown) {
  const lines = String(markdown || '').split(/\r?\n/);
  const title = clean((lines.find(line => line.startsWith('# ')) || '').slice(2));
  const sections = {};
  let current = null;
  for (const raw of lines) {
    if (raw.startsWith('## ')) {
      const heading = raw.slice(3);
      const found = SECTIONS.find(section => section.match.test(heading));
      current = found ? found.key : null;
      if (current && !sections[current]) sections[current] = { bullets: [], text: [] };
      continue;
    }
    if (!current || raw.startsWith('#')) continue;
    const line = raw.trim();
    if (line.startsWith('- ')) sections[current].bullets.push(clean(line.slice(2)));
    else if (line && !line.startsWith('|')) sections[current].text.push(clean(line));
  }
  const result = {};
  for (const [key, value] of Object.entries(sections)) result[key] = value.bullets.length ? value.bullets : value.text;
  return { title, sections: result };
}
