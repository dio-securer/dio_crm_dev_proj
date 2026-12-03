// The comparison of two versions (F11-5): per changed file, the lines added and removed with a few lines around them.
import { useTranslation } from 'react-i18next';
import type { FileDiff } from './version-api';

export function VersionDiff({ from, to, files }: { from: number; to: number; files: FileDiff[] }) {
  const { t } = useTranslation();
  return (
    <section className="version-diff" data-version-diff={`${from}-${to}`} aria-label={t('versionScreen.compareTitle', { from, to })}>
      <h3>{t('versionScreen.compareTitle', { from, to })}</h3>
      {files.length === 0 && <p data-version-same>{t('versionScreen.same')}</p>}
      {files.map(f => (
        <details key={f.path} open={files.length <= 5} data-diff-file={f.path}>
          <summary><code>{f.path}</code> · {t(`versionScreen.change_${f.change}`)}</summary>
          <pre className="version-diff-lines">{f.lines.map((l, i) => l.op === 'skip'
            ? <span key={i} className="version-diff-skip">{t('versionScreen.skipped', { count: l.count })}</span>
            : <span key={i} data-op={l.op} className={l.op === '+' ? 'version-diff-add' : l.op === '-' ? 'version-diff-del' : undefined}>{l.op === '=' ? ' ' : l.op} {l.text}</span>)}</pre>
        </details>))}
    </section>
  );
}
