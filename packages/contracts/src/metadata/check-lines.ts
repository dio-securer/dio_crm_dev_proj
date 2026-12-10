// F16-4: child rows edited as one table on the parent's detail screen (object.json `lines`). The child must point at the
// parent through `via`; the columns are live child fields (not the via or number field); the number field is an integer;
// the split tool divides a parent number field over a child number field shown as a column.
import { Context, at, useField } from './context';
import { DETAILS } from './messages';
import type { ObjectBundle } from './schemas';
import { FORMULA_TYPES } from './schemas';

export function checkLines(ctx: Context, ob: ObjectBundle, base: string) {
  const seen = new Set<string>();
  (ob.object.lines ?? []).forEach((l, i) => {
    const path = `${base}/object/lines${at(l.object, i)}`;
    const bad = (detail: string) => ctx.add('C13_LINES', path, { name: l.object, detail });
    const child = ctx.objects.get(l.object);
    const via = child?.object.fields.find(f => f.key === l.via);
    if (!child || seen.has(l.object) || via?.type !== 'reference' || via.referenceObject !== ob.object.key || via.deprecated) return bad(DETAILS.linesObject);
    seen.add(l.object);
    useField(ctx, l.object, l.via, `${path}/via`);
    const live = (key: string) => child.object.fields.find(f => f.key === key && !f.deprecated);
    const cols = new Set<string>();
    for (const c of l.columns) {
      if (!live(c) || cols.has(c) || c === l.via || c === l.numberField) return bad(DETAILS.linesColumn);
      cols.add(c);
      useField(ctx, l.object, c, `${path}/columns`);
    }
    if (l.numberField !== undefined && live(l.numberField)?.type !== 'integer') return bad(DETAILS.linesNumber);
    if (l.split) {
      const amount = live(l.split.amount), of = ob.object.fields.find(f => f.key === l.split!.of && !f.deprecated);
      if (!amount || !cols.has(amount.key) || !FORMULA_TYPES.includes(amount.type) || !of || !FORMULA_TYPES.includes(of.type)) return bad(DETAILS.linesSplit);
    }
    // F17-2: the parent's values written onto every row.
    for (const c of l.copy ?? []) {
      const mine = ob.object.fields.find(f => f.key === c && !f.deprecated), theirs = live(c);
      if (!mine || !theirs || mine.type !== theirs.type || cols.has(c) || c === l.via || c === l.numberField) return bad(DETAILS.linesCopy);
      useField(ctx, l.object, c, `${path}/copy`);
    }
  });
}
