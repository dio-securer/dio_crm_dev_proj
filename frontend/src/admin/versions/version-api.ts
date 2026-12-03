// The version screen's calls (F11-5): the list in pages, the comparison of two versions and going back to a chosen version.
// The server decides who may read, compare and go back; these only shape the answers.
import { apiGet, apiPost } from '../../api';
import { VERSIONS } from '../screen/screen-api';

export type VersionStatus = 'staging' | 'published' | 'superseded' | 'rolled_back' | 'discarded';
export interface VersionSummary { id: number; status: VersionStatus; createdBy: string; createdAt: string; publishedAt?: string; note?: string; baseId?: number; previousId?: number }
export interface VersionPage { items: VersionSummary[]; publishedId?: number; canPublish: boolean; next?: number }
export type DiffLine = { op: '=' | '+' | '-'; text: string } | { op: 'skip'; count: number };
export interface FileDiff { path: string; change: 'added' | 'removed' | 'changed'; lines: DiffLine[] }

export const readVersions = (before?: number) => apiGet<VersionPage>(`${VERSIONS}?limit=50${before ? `&before=${before}` : ''}`);
export const compareVersions = (from: number, to: number) => apiGet<{ from: number; to: number; files: FileDiff[] }>(`${VERSIONS}/compare?from=${from}&to=${to}`);
export const restoreVersion = (id: number) => apiPost<{ id: number; status: string }>(`${VERSIONS}/${id}/restore`, {});
/** A version that was published and then replaced can be published again. */
export const restorable = (v: VersionSummary) => v.status === 'superseded' || v.status === 'rolled_back';
