import { failureLine } from './erp-worker-main';

describe('erp-worker failure line (F13b)', () => {
  it('says which side failed and its code, never the message', () => {
    expect(failureLine(Object.assign(new Error('Failed to connect to 10.0.0.1'), { name: 'ConnectionError', code: 'ESOCKET' }))).toBe('failed at the relay DB (158): ConnectionError ESOCKET');
    expect(failureLine(Object.assign(new Error('password authentication failed for user x'), { code: '28P01' }))).toBe('failed at the CRM database (PostgreSQL): Error 28P01');
    expect(failureLine(new Error('SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string'))).toBe('CRM database: CRM_DB_PASSWORD is not set');
  });
});
