// A feature switched per company (F13-2): metadata/features.json names the companies by code (F13-1). The older services
// know a company by its database number only, so the code is read from crm_company in the caller's transaction.
// A feature the published settings do not name keeps the older behaviour (on), so nothing changes before a publish.
import { featureOnFor } from '@dio-crm/contracts/metadata';
import type { EngineFeatures } from '@dio-crm/contracts/metadata';

export interface FeatureSource { model(): Promise<{ bundle: { features?: EngineFeatures } }> }
/** Any query of the older services (DbQuery, or the configured runtime's domain query): only the rows are read. */
export type RowsQuery = <T = any>(text: string, params?: Record<string, unknown>) => Promise<{ recordset: T[] }>; // eslint-disable-line @typescript-eslint/no-explicit-any

let published: FeatureSource | undefined;
/** The running server's published settings, set once by EngineApiService, for code that Nest does not inject into. */
export const useFeatureSource = (source: FeatureSource | undefined): void => { published = source; };
export const featureSource = (): FeatureSource | undefined => published;

export const ERP_INTEGRATION = 'erp_integration';

export async function companyCodeOf(query: RowsQuery, companyId: number): Promise<string | undefined> {
  const r = await query<{ company_code: string | null }>('SELECT company_code FROM crm_company WHERE company_id=@companyId', { companyId });
  const code = r.recordset[0]?.company_code;
  return code ? String(code) : undefined;
}

/** Is the feature on for this company? Without a source, or when the settings do not name the feature: on. */
export async function companyFeatureOn(source: FeatureSource | undefined, query: RowsQuery, companyId: number, key: string): Promise<boolean> {
  if (!source) return true;
  const features = (await source.model()).bundle.features;
  if (!(features?.items ?? []).some(f => f.key === key)) return true;
  return featureOnFor(features, key, await companyCodeOf(query, companyId));
}
