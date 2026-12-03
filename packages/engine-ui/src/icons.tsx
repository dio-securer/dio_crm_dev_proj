// Small line icons for the narrow-screen layout (F10-9), the same drawings the legacy lead screens use.
// Drawings from Lucide (https://lucide.dev): ISC License, Copyright (c) Lucide Icons and Contributors.
type Shape = { d: string } | { cx: number; cy: number; r: number } | { x1: number; y1: number; x2: number; y2: number } | { x: number; y: number; width: number; height: number; rx: number };
const ICONS: Record<string, Shape[]> = {
  building: [{ d: 'M10 12h4' }, { d: 'M10 8h4' }, { d: 'M14 21v-3a2 2 0 0 0-4 0v3' }, { d: 'M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2' }, { d: 'M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16' }],
  phone: [{ d: 'M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384' }],
  user: [{ cx: 12, cy: 8, r: 5 }, { d: 'M20 21a8 8 0 0 0-16 0' }],
  calendar: [{ d: 'M8 2v3' }, { d: 'M16 2v3' }, { x: 3, y: 3, width: 18, height: 18, rx: 2 }, { d: 'M3 9h18' }, { d: 'M8 13h.01' }, { d: 'M12 13h.01' }, { d: 'M16 13h.01' }, { d: 'M8 17h.01' }, { d: 'M12 17h.01' }, { d: 'M16 17h.01' }],
  next: [{ d: 'm9 18 6-6-6-6' }],
  back: [{ d: 'm15 18-6-6 6-6' }],
  more: [{ cx: 12, cy: 12, r: 1 }, { cx: 19, cy: 12, r: 1 }, { cx: 5, cy: 12, r: 1 }],
  pin: [{ d: 'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0' }, { cx: 12, cy: 10, r: 3 }],
  edit: [{ d: 'M12.659 22H18a2 2 0 0 0 2-2V8a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 14 2H6a2 2 0 0 0-2 2v9.34' }, { d: 'M14 2v5a1 1 0 0 0 1 1h5' }, { d: 'M10.378 12.622a1 1 0 0 1 3 3.003L8.36 20.637a2 2 0 0 1-.854.506l-2.867.837a.5.5 0 0 1-.62-.62l.836-2.869a2 2 0 0 1 .506-.853z' }],
  search: [{ cx: 11, cy: 11, r: 8 }, { d: 'm21 21-4.3-4.3' }],
  link: [{ d: 'M9 17H7A5 5 0 0 1 7 7h2' }, { d: 'M15 7h2a5 5 0 1 1 0 10h-2' }, { x1: 8, y1: 12, x2: 16, y2: 12 }],
};
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg className="engine-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {ICONS[name].map((s, i) => ('d' in s ? <path key={i} d={s.d} /> : 'r' in s ? <circle key={i} {...s} /> : 'x1' in s ? <line key={i} {...s} /> : <rect key={i} {...s} />))}
    </svg>
  );
}
