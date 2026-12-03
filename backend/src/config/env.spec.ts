// F11-8: the database address, account and password are never built in; production refuses to start without them.
const load = (vars: Record<string, string>) => {
  const saved = { ...process.env };
  for (const k of Object.keys(process.env)) if (k.startsWith('CRM_DB_') || k.startsWith('JWT_') || k === 'NODE_ENV' || k === 'CORS_ORIGINS') delete process.env[k];
  Object.assign(process.env, vars);
  try {
    let env: any;
    jest.isolateModules(() => { env = require('./env').env; });
    return env;
  } finally { process.env = saved; }
};
const production = { NODE_ENV: 'production', JWT_ACCESS_SECRET: 'a'.repeat(40), JWT_REFRESH_SECRET: 'b'.repeat(40), CORS_ORIGINS: 'https://crm.example.com' };

describe('database settings (F11-8)', () => {
  it('builds in no account or password', () => {
    const env = load({ NODE_ENV: 'test' });
    expect([env.CRM_DB_SERVER, env.CRM_DB_PORT, env.CRM_DB_DATABASE, env.CRM_DB_USER, env.CRM_DB_PASSWORD]).toEqual(['localhost', 1433, '', '', '']);
  });
  it('production starts only with a database, an account and a real password', () => {
    expect(() => load(production)).toThrow(/CRM_DB_PASSWORD/);
    expect(() => load({ ...production, CRM_DB_DATABASE: 'crm', CRM_DB_USER: 'crm', CRM_DB_PASSWORD: 'CHANGE_ME' })).toThrow(/CRM_DB_PASSWORD/);
    expect(() => load({ ...production, CRM_DB_USER: 'crm', CRM_DB_PASSWORD: 'x' })).toThrow(/CRM_DB_DATABASE/);
    expect(load({ ...production, CRM_DB_DATABASE: 'crm', CRM_DB_USER: 'crm', CRM_DB_PASSWORD: 'secret-from-env' }).CRM_DB_USER).toBe('crm');
  });
});
