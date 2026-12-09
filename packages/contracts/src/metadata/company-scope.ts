// Which companies use a thing (F13-1, F13 정의 "여러 지역 클라우드 배포를 막지 않기"). A company is named by its code
// (crm_company.company_code), never by its database number: each region has its own database, so the same company has a
// different number in each one but the same code. Absent or empty: every company. A value, never a branch in code (G06).
import { z } from 'zod';

export const COMPANY_CODE = /^[A-Za-z0-9_-]{1,30}$/;
export const companyCodesSchema = z.array(z.string().regex(COMPANY_CODE)).max(500);

/** Does a thing with these companies apply to this company? Without a known company only unrestricted things apply. */
export const forCompany = (scoped: { companyCodes?: readonly string[] }, companyCode: string | undefined): boolean =>
  !scoped.companyCodes || scoped.companyCodes.length === 0 || (companyCode !== undefined && scoped.companyCodes.includes(companyCode));

/** metadata/features.json: a switch per feature, optionally only for some companies (e.g. erp_integration). */
export const engineFeatureSchema = z.object({
  key: z.string().min(1).max(100),
  enabled: z.boolean(),
  companyCodes: companyCodesSchema.optional(),
}).strict();
export type EngineFeature = z.infer<typeof engineFeatureSchema>;
export const engineFeaturesSchema = z.object({ items: z.array(engineFeatureSchema) }).strict();
export type EngineFeatures = z.infer<typeof engineFeaturesSchema>;

/** Is this feature on for this company? Off when the settings do not name it. */
export const featureOnFor = (features: EngineFeatures | undefined, key: string, companyCode: string | undefined): boolean =>
  (features?.items ?? []).some(f => f.key === key && f.enabled && forCompany(f, companyCode));
