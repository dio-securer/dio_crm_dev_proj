import { relaySettingsFrom } from './relay-settings';

const base = { CRM_ERP_RELAY_DB_SERVER: 'relay.local', CRM_ERP_RELAY_DB_DATABASE: 'relay', CRM_ERP_RELAY_DB_USER: 'u', CRM_ERP_RELAY_DB_PASSWORD: 'p' };

describe('ERP relay DB settings (F13b-1)', () => {
  it('reads the connection from the environment, encrypted and read-only by default', () => {
    const s = relaySettingsFrom(base);
    expect(s.config).toMatchObject({ server: 'relay.local', port: 1433, database: 'relay', user: 'u', password: 'p',
      options: { encrypt: true, trustServerCertificate: false, readOnlyIntent: true } });
    expect(s.schema).toBe('dbo');
    expect(s.target).toEqual({ port: 1433, database: 'relay', encrypt: true });
  });
  it('names every missing value and never echoes the password', () => {
    expect(() => relaySettingsFrom({ CRM_ERP_RELAY_DB_PASSWORD: 'secret-value' })).toThrow(/CRM_ERP_RELAY_DB_SERVER.*CRM_ERP_RELAY_DB_DATABASE.*CRM_ERP_RELAY_DB_USER/);
    try { relaySettingsFrom({ CRM_ERP_RELAY_DB_PASSWORD: 'secret-value' }); } catch (e) { expect(String(e)).not.toContain('secret-value'); }
  });
  it('takes port, schema, TLS and time limits; refuses a schema name that is not a plain identifier', () => {
    const s = relaySettingsFrom({ ...base, CRM_ERP_RELAY_DB_PORT: '14333', CRM_ERP_RELAY_DB_SCHEMA: 'crm', CRM_ERP_RELAY_DB_ENCRYPT: 'false',
      CRM_ERP_RELAY_DB_TRUST_CERT: 'true', CRM_ERP_RELAY_DB_REQUEST_TIMEOUT_MS: '5000', CRM_ERP_RELAY_DB_LOCK_TIMEOUT_MS: '2000' });
    expect(s.config).toMatchObject({ port: 14333, requestTimeout: 5000, options: { encrypt: false, trustServerCertificate: true } });
    expect([s.schema, s.lockTimeoutMs]).toEqual(['crm', 2000]);
    expect(() => relaySettingsFrom({ ...base, CRM_ERP_RELAY_DB_SCHEMA: 'dbo; DROP' })).toThrow(/CRM_ERP_RELAY_DB_SCHEMA/);
  });
});
