// F13-304: the published model whose commonCode fields read the caller's company codes (crm_base_code, read once per call).
import { withCommonCodes } from '@dio-crm/engine';
import type { CommonCodeValue, RuntimeModel } from '@dio-crm/engine';
import type { CommonCodeSource } from '../../database/crm-common-code-field';

/** The ERP main codes the published fields read. */
function commonCodeMains(model: RuntimeModel): string[] {
  return [...new Set(model.bundle.objects.flatMap(o => o.object.fields.map(f => f.commonCode).filter((m): m is string => !!m)))];
}

/** The same published version, its model reading the company's codes; no company: none offered. */
export async function withCompanyCodes<C extends { model: RuntimeModel }>(current: C, codes: CommonCodeSource | undefined, companyCode: string | undefined): Promise<C> {
  const mains = commonCodeMains(current.model);
  if (!mains.length || !codes) return current;
  const found = companyCode ? await codes.codes(companyCode, mains) : new Map<string, CommonCodeValue[]>();
  return Object.assign(Object.create(current) as C, { model: withCommonCodes(current.model, main => found.get(main) ?? []) });
}
