// The read-only box-and-arrow picture of a workflow (F4-5). It draws the map being edited; it edits nothing.
import { BOX, Workflow, diagram } from './workflow-model';

export function WorkflowDiagram({ workflow, stateLabel, actionLabel, title }: { workflow: Workflow; stateLabel: (code: string) => string; actionLabel: (key: string) => string; title: string }) {
  const d = diagram(workflow, actionLabel);
  const mid = (b: { x: number; y: number }) => ({ x: b.x + BOX.width / 2, y: b.y + BOX.height / 2 });
  return (
    <figure className="workflow-diagram" data-workflow="diagram">
      <figcaption>{title}</figcaption>
      <svg role="img" aria-label={title} width={d.width} height={d.height} viewBox={`0 0 ${d.width} ${d.height}`}>
        <defs><marker id="workflow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" className="workflow-arrow-head" /></marker></defs>
        {d.arrows.map(a => {
          const p = mid(a.from), q = mid(a.to), bend = a.back ? 28 : 0;
          const cx = (p.x + q.x) / 2 + bend, cy = (p.y + q.y) / 2 - bend;
          return (
            <g key={`${a.from.state}-${a.to.state}`} data-arrow={`${a.from.state}->${a.to.state}`} className={a.back ? 'workflow-edge workflow-back' : 'workflow-edge'}>
              <path d={`M${p.x},${p.y} Q${cx},${cy} ${q.x},${q.y}`} markerEnd="url(#workflow-arrow)" />
              <text x={cx} y={cy}>{a.label}</text>
            </g>
          );
        })}
        {d.boxes.map(b => (
          <g key={b.state} data-box={b.state} className={b.state === workflow.startState ? 'workflow-box workflow-start' : 'workflow-box'}>
            <rect x={b.x} y={b.y} width={BOX.width} height={BOX.height} rx={8} />
            <text x={b.x + BOX.width / 2} y={b.y + BOX.height / 2 + 4} textAnchor="middle">{stateLabel(b.state)}</text>
          </g>
        ))}
      </svg>
    </figure>
  );
}
