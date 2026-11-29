// F3-3: which lead screen /leads shows. 'engine' sends /leads to the generic engine screens (/engine/lead, drawn from
// published metadata over /api/engine); anything else keeps the existing lead screen until parity is confirmed
// (docs/framework/stage-reports/F3.md lists the gaps). A deploy setting, not a per-user one: VITE_CRM_LEAD_SCREEN.
export type LeadScreenMode = 'engine' | 'legacy';
export function leadScreenMode(raw: unknown): LeadScreenMode {
  return typeof raw === 'string' && raw.trim().toLowerCase() === 'engine' ? 'engine' : 'legacy';
}
/** Where /leads goes in engine mode: the engine route of the lead object, keeping a ?view= of the list. */
export function engineLeadPath(search: string): string {
  const view = new URLSearchParams(search).get('view');
  return view && /^[a-z][a-z0-9_]{0,99}$/.test(view) ? `/engine/lead?view=${view}` : '/engine/lead';
}
