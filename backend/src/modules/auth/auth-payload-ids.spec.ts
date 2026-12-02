// The SQL Server driver returns bigint columns as strings ("12"). The request boundary demands a numeric token sub
// (Number.isSafeInteger), so the login payload must carry numbers or every call after login fails with INVALID_CONTEXT.
import { AuthService } from './auth.service';

describe('login payload ids', () => {
  it('turns bigint ids read as strings into numbers', async () => {
    const query = async () => ({ recordset: [] });
    const svc = new AuthService({ query } as any, {} as any);
    const row = { user_id: '12', public_id: 'p', login_id: 'l', user_name: 'n', company_id: '-1', organization_id: '1', password_hash: 'h' };
    const payload = await (svc as any).buildPayload(row);
    expect(payload.sub).toBe(12);
    expect(Number.isSafeInteger(payload.sub)).toBe(true);
    expect(payload.companyId).toBe(-1);
    expect(payload.organizationId).toBe(1);
    expect(payload.scope).toBe('SELF');
  });
  it('keeps a missing organization missing', async () => {
    const svc = new AuthService({ query: async () => ({ recordset: [] }) } as any, {} as any);
    const payload = await (svc as any).buildPayload({ user_id: 3, public_id: 'p', login_id: 'l', user_name: 'n', company_id: 5, organization_id: null, password_hash: 'h' });
    expect(payload.sub).toBe(3);
    expect(payload.organizationId).toBeUndefined();
  });
});
