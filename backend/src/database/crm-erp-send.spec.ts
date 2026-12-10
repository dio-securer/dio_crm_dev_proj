// F13b-5: the requests waiting for the ERP, counted by interface (no request content is read).
import fs from 'node:fs';
import path from 'node:path';
import { pgliteDb } from '../../test/support/pglite-db';
import { waitingRequests } from './crm-erp-send';

describe('waiting ERP requests (F13b-5)', () => {
  it('counts the requests still waiting, by interface', async () => {
    const db = await pgliteDb();
    try {
      const foundation = fs.readFileSync(path.join(__dirname, '../../../database/postgres/migrations/001_phase1_foundation.sql'), 'utf8');
      const table = /CREATE TABLE IF NOT EXISTS crm_interface_log\([\s\S]*?\n\);/.exec(foundation);
      if (!table) throw new Error('crm_interface_log not in the foundation script');
      await db.script(table[0]);
      await db.transaction(async q => {
        for (const [code, status] of [['IF-ERP-002', 'REQUESTING'], ['IF-ERP-002', 'REQUESTING'], ['IF-ERP-007', 'REQUESTING'], ['IF-ERP-007', 'SUCCESS']]) {
          await q(`INSERT INTO crm_interface_log (company_id, request_id, interface_code, direction, status) VALUES (1, gen_random_uuid(), @code, 'OUT', @status)`, { code, status });
        }
      });
      expect(await db.transaction(q => waitingRequests(q))).toEqual([{ code: 'IF-ERP-002', waiting: 2 }, { code: 'IF-ERP-007', waiting: 1 }]);
    } finally { await db.close(); }
  });
});
