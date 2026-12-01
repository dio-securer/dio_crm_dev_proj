// In-app notification load-time checks (F5-1, docs/framework/design/F5-approval.md): metadata/notifications.json.
const { test } = require('node:test');
const { m, variant, expectIssue, expectClean, assert } = require('./helpers.cjs');

const EVENTS = { APPROVAL_REQUESTED: 'APPROVER', APPROVAL_APPROVED: 'REQUESTER', APPROVAL_REJECTED: 'REQUESTER', APPROVAL_CANCELLED: 'APPROVER', RECORD_STATE_CHANGED: 'RECORD_OWNER' };
const keyOf = event => `engine.notification.${event.toLowerCase()}`;
/** The fixture with all five events and their texts in both locales, changed by `edit(notifications, bundle)`. */
const withNotifications = (edit = () => {}) => variant(b => {
  b.notifications = { events: Object.entries(EVENTS).map(([eventKey, recipientSelector]) => ({ eventKey, recipientSelector, channels: ['IN_APP'], templateKey: keyOf(eventKey) })), templates: [] };
  for (const locale of ['ko-KR', 'en-US']) for (const event of Object.keys(EVENTS)) b.terms.translations.push({ termKey: keyOf(event), locale, text: `${event} ${locale}` });
  edit(b.notifications, b);
});
const N = 'notifications/events';

test('the five events with their recipients are clean, and the engine names the same table', () => {
  expectClean(withNotifications());
  assert.deepEqual({ ...m.NOTIFICATION_EVENTS }, EVENTS);
});

test('the file is metadata/notifications.json and reads back the same', () => {
  const b = withNotifications();
  const files = m.filesFromBundle(b);
  assert.ok(files.some(f => f.path === 'metadata/notifications.json'));
  const back = m.bundleFromFiles(files);
  assert.deepEqual(back.issues, []);
  assert.deepEqual(back.bundle.notifications, b.notifications);
});

test('N01 an event the engine does not raise', () => {
  const issues = expectIssue(withNotifications(n => { n.events[0].eventKey = 'APPROVAL_ESCALATED'; }), 'N01_NOTIFICATION_UNKNOWN_EVENT', `${N}[APPROVAL_ESCALATED]/eventKey`);
  assert.match(issues.find(i => i.code === 'N01_NOTIFICATION_UNKNOWN_EVENT').message, /RECORD_STATE_CHANGED/);
});

test('N02 a recipient that does not fit the event', () => {
  expectIssue(withNotifications(n => { n.events[0].recipientSelector = 'REQUESTER'; }), 'N02_NOTIFICATION_RECIPIENT', `${N}[APPROVAL_REQUESTED]/recipientSelector`);
  expectIssue(withNotifications(n => { n.events[1].recipientSelector = 'APPROVER'; }), 'N02_NOTIFICATION_RECIPIENT', `${N}[APPROVAL_APPROVED]/recipientSelector`);
  expectIssue(withNotifications(n => { n.events[4].recipientSelector = 'EVERYONE'; }), 'N02_NOTIFICATION_RECIPIENT', `${N}[RECORD_STATE_CHANGED]/recipientSelector`);
});

test('N03 EMAIL, no channel, or templates in the file', () => {
  expectIssue(withNotifications(n => { n.events[0].channels = ['IN_APP', 'EMAIL']; }), 'N03_NOTIFICATION_UNSUPPORTED', `${N}[APPROVAL_REQUESTED]/channels[#1]`);
  expectIssue(withNotifications(n => { n.events[0].channels = []; }), 'N03_NOTIFICATION_UNSUPPORTED', `${N}[APPROVAL_REQUESTED]/channels`);
  expectIssue(withNotifications(n => { n.templates = [{ key: 'x', locale: 'ko-KR', text: 'x' }]; }), 'N03_NOTIFICATION_UNSUPPORTED', 'notifications/templates');
});

test('R08 the same event twice, R04 a text without both translations', () => {
  expectIssue(withNotifications(n => { n.events.push(structuredClone(n.events[0])); }), 'R08_DUPLICATE_KEY', `${N}[APPROVAL_REQUESTED]/eventKey`);
  expectIssue(withNotifications((n, b) => { b.terms.translations = b.terms.translations.filter(t => !(t.termKey === keyOf('APPROVAL_REJECTED') && t.locale === 'en-US')); }),
    'R04_MISSING_TRANSLATION', `${N}[APPROVAL_REJECTED]/templateKey`);
});

test('no notifications file: no notifications, nothing to check', () => {
  expectClean(variant(() => {}));
  assert.equal(m.bundleFromFiles(m.filesFromBundle(variant(() => {}))).bundle.notifications, undefined);
});
