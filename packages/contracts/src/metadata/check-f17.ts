// F17-1, F17-2: the checks of company settings (settings.json) and of unique field groups (object `uniqueKeys`).
import { Context, at, checkUnique, useField } from './context';
import { SETTING_KINDS, settingValueFits } from './company-settings';
import type { SettingValue } from './company-settings';
import type { ObjectBundle } from './schemas';

/** C15_SETTING: a known key, values of its kind, codes of the named group, no company named twice. Keys appear once (R08). */
export function checkSettings(ctx: Context): void {
  const items = ctx.bundle.settings?.items ?? [];
  checkUnique(ctx, items.map((s, i) => ({ name: s.key, path: `settings/items${at(s.key, i)}` })), 'setting');
  items.forEach((s, i) => {
    const path = `settings/items${at(s.key, i)}`;
    const kind = SETTING_KINDS[s.key];
    if (!kind) return ctx.add('C15_SETTING', `${path}/key`, { key: s.key, value: s.key });
    const check = (value: SettingValue, p: string) => {
      const codes = kind.type === 'codes' ? new Set((ctx.bundle.codes?.groups ?? []).find(g => g.key === kind.codeGroup)?.values.map(v => v.code) ?? []) : undefined;
      const bad = !settingValueFits(kind, value) || (codes !== undefined && (value as string[]).some(v => !codes.has(v)));
      if (bad) ctx.add('C15_SETTING', p, { key: s.key, value: JSON.stringify(value) });
    };
    check(s.value, `${path}/value`);
    const named = new Set<string>();
    (s.companies ?? []).forEach((c, j) => {
      check(c.value, `${path}/companies[#${j}]/value`);
      for (const code of c.companyCodes) {
        if (named.has(code)) ctx.add('C15_SETTING', `${path}/companies[#${j}]/companyCodes`, { key: s.key, value: code });
        named.add(code);
      }
    });
  });
}

/** C16_UNIQUE_KEY: every field of a group is a live field of the object, once per group; no group twice. */
export function checkUniqueKeys(ctx: Context, ob: ObjectBundle, base: string): void {
  const seen = new Set<string>();
  (ob.object.uniqueKeys ?? []).forEach((group, i) => {
    const path = `${base}/object/uniqueKeys[#${i}]`;
    const name = [...group].sort().join(',');
    if (new Set(group).size !== group.length || seen.has(name)) ctx.add('C16_UNIQUE_KEY', path, { name: group.join(', ') });
    seen.add(name);
    group.forEach((f, j) => {
      useField(ctx, ob.object.key, f, `${path}[#${j}]`);
      if (ob.object.fields.find(d => d.key === f)?.deprecated) ctx.add('C16_UNIQUE_KEY', `${path}[#${j}]`, { name: f });
    });
  });
}
