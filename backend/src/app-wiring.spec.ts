// The application's wiring, loaded the way main.ts loads it: every controller and provider of AppModule (and of the modules
// it imports) must get a defined class for each constructor argument. An import loop leaves one undefined while the
// module is still loading, and Nest then refuses to start (F10: engine-writes -> engine-users -> EngineApiService).
import 'reflect-metadata';

type Ctor = abstract new (...args: never[]) => unknown;

function classesOf(mod: unknown, seen = new Set<unknown>()): Ctor[] {
  if (!mod || seen.has(mod)) return [];
  seen.add(mod);
  const target = (mod as { module?: unknown }).module ?? mod;
  const list = (key: string) => (Reflect.getMetadata(key, target as object) ?? []) as unknown[];
  const own = [...list('controllers'), ...list('providers')].filter((c): c is Ctor => typeof c === 'function');
  return [...own, ...list('imports').flatMap(m => classesOf(m, seen))];
}

describe('application wiring', () => {
  it('every constructor argument of a controller or provider is defined at boot', () => {
    let AppModule: unknown;
    jest.isolateModules(() => { ({ AppModule } = require('./app.module')); });
    const classes = classesOf(AppModule);
    expect(classes.length).toBeGreaterThan(10);
    const broken = classes.flatMap(c => ((Reflect.getMetadata('design:paramtypes', c) ?? []) as unknown[])
      .map((t, i) => (t === undefined ? `${c.name} argument ${i}` : '')).filter(Boolean));
    expect(broken).toEqual([]);
  });
});
