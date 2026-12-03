// Loading and failure states of the engine pages (F2-5), split from EngineObjectPage.tsx (F11-3) to keep it within the size limit.
import { ReactNode } from 'react';
import type { EngineUiModel, Failure } from './types';
import { TEXT, errorText, textOf } from './text';
import type { Loaded } from './use-load';

/** Loading and failure states. Before the model has arrived there are no texts yet, so a failure shows its code. */
export function Pending({ loaded, model, children }: { loaded: Loaded<unknown> & { reload: () => void }; model?: EngineUiModel; children: () => ReactNode }) {
  if (loaded.state === 'loading') return <p className="engine-status" role="status" aria-busy="true">{model ? textOf(model, TEXT.loading) : ''}</p>;
  if (loaded.state === 'failed') return <FailureNote failure={loaded.failure} model={model} retry={loaded.reload} />;
  return <>{children()}</>;
}
function FailureNote({ failure, model, retry }: { failure: Failure; model?: EngineUiModel; retry: () => void }) {
  return (
    <div className="engine-banner" role="alert" data-error={failure.code}>
      <p>{model ? errorText(model, failure.code) : failure.code}</p>
      {model && <button type="button" className="engine-button" onClick={retry}>{textOf(model, TEXT.retry)}</button>}
    </div>
  );
}
