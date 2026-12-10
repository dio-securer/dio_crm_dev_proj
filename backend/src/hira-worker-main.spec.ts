// REQ-7: the command line of the HIRA prospects run and the saved-list reader. SYNTHETIC.
import { itemsOfFile, parseHiraArgs, summaryOf } from './hira-worker-main';

describe('hira-worker-main', () => {
  it('needs a company; --apply and --file are optional; anything else is refused', () => {
    expect(parseHiraArgs(['--company', '1'])).toEqual({ company: 1, apply: false });
    expect(parseHiraArgs(['--company', '-1', '--file', 'a.json', '--apply'])).toEqual({ company: -1, apply: true, file: 'a.json' });
    expect(parseHiraArgs(['--company', '1', '--area-file', 'r.json'])).toEqual({ company: 1, apply: false, areaFile: 'r.json' });
    expect(parseHiraArgs([])).toHaveProperty('error');
    expect(parseHiraArgs(['--company', '0'])).toHaveProperty('error');
    expect(parseHiraArgs(['--company', '1', '--force'])).toHaveProperty('error');
  });
  it('a saved list is an array of items or a whole response', () => {
    expect(itemsOfFile('[{"ykiho":"a"}]')).toEqual([{ ykiho: 'a' }]);
    expect(itemsOfFile('{"response":{"body":{"items":{"item":{"ykiho":"b"}}}}}')).toEqual([{ ykiho: 'b' }]);
    expect(itemsOfFile('{"response":{"body":{"items":""}}}')).toEqual([]);
  });
  it('the summary names the counts only', () => {
    const lines = summaryOf({ company: 1, apply: false, runId: 'r', items: 3, clinics: 2, skipped: 1, duplicate: { CODE: 1 }, created: 1, check: 0, refused: {},
      assigned: 0, unassigned: { NO_AREA_OWNER: 1 }, reassigned: 0, closedSuspect: 0, reopened: 0, areaRows: 0 });
    expect(lines[0]).toBe('[hira] dry run company 1: items 3, dental clinics 2, skipped 1');
    expect(lines.join('\n')).toContain('unassigned: NO_AREA_OWNER 1');
  });
});
