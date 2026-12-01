// In-app notification recipients and texts (F5-2): configured events only, never to the actor, once per person.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const e = require('../dist');

const EVENTS = { APPROVAL_REQUESTED: 'APPROVER', APPROVAL_APPROVED: 'REQUESTER', APPROVAL_REJECTED: 'REQUESTER', APPROVAL_CANCELLED: 'APPROVER', RECORD_STATE_CHANGED: 'RECORD_OWNER' };
const bundle = (edit = x => x) => ({ notifications: { events: edit(Object.entries(EVENTS).map(([eventKey, recipientSelector]) => ({ eventKey, recipientSelector, channels: ['IN_APP'], templateKey: `engine.notification.${eventKey.toLowerCase()}` }))), templates: [] } });
const to = list => list.map(n => `${n.eventKey}>${n.recipient}`);

test('each event goes to its one recipient, in upper case, with its text key', () => {
  const people = { actor: 's-1', requester: 's-1', approver: 'h-1', owner: 'o-1' };
  assert.deepEqual(to(e.notificationsFor(bundle(), ['APPROVAL_REQUESTED'], people)), ['APPROVAL_REQUESTED>H-1']);
  const [n] = e.notificationsFor(bundle(), ['APPROVAL_REQUESTED'], people);
  assert.equal(n.templateKey, 'engine.notification.approval_requested');
  assert.deepEqual(to(e.notificationsFor(bundle(), ['APPROVAL_REJECTED'], { ...people, actor: 'h-1' })), ['APPROVAL_REJECTED>S-1']);
  assert.deepEqual(to(e.notificationsFor(bundle(), ['APPROVAL_CANCELLED'], people)), ['APPROVAL_CANCELLED>H-1']);
  assert.deepEqual(to(e.notificationsFor(bundle(), ['APPROVAL_APPROVED', 'RECORD_STATE_CHANGED'], { ...people, actor: 'h-1' })), ['APPROVAL_APPROVED>S-1', 'RECORD_STATE_CHANGED>O-1']);
});

test('nobody is told of what they did; one notice per person per occurrence', () => {
  assert.deepEqual(e.notificationsFor(bundle(), ['RECORD_STATE_CHANGED'], { actor: 'o-1', owner: 'O-1' }), []);
  // The owner is the requester: APPROVED reached them, so no second notice for the same transition.
  assert.deepEqual(to(e.notificationsFor(bundle(), ['APPROVAL_APPROVED', 'RECORD_STATE_CHANGED'], { actor: 'h-1', requester: 's-1', approver: 'h-1', owner: 'S-1' })), ['APPROVAL_APPROVED>S-1']);
  assert.deepEqual(e.notificationsFor(bundle(), ['RECORD_STATE_CHANGED'], { actor: 'x', owner: '  ' }), []);
  assert.deepEqual(e.notificationsFor(bundle(), ['RECORD_STATE_CHANGED'], { actor: 'x' }), []);
});

test('no file, an event not listed, or not on IN_APP: no notice', () => {
  const people = { actor: 's-1', approver: 'h-1' };
  assert.deepEqual(e.notificationsFor({}, ['APPROVAL_REQUESTED'], people), []);
  assert.deepEqual(e.notificationsFor(bundle(list => list.filter(x => x.eventKey !== 'APPROVAL_REQUESTED')), ['APPROVAL_REQUESTED'], people), []);
  assert.deepEqual(e.notificationsFor(bundle(list => list.map(x => ({ ...x, channels: ['EMAIL'] }))), ['APPROVAL_REQUESTED'], people), []);
  assert.deepEqual(e.notificationsFor(bundle(list => list.map(x => ({ ...x, recipientSelector: 'REQUESTER' }))), ['APPROVAL_REQUESTED'], { ...people, requester: 'r' }), []);
});

test('the owner field is the first own rule of access.json', () => {
  assert.equal(e.recordOwnerField({ access: { rules: [{ kind: 'members', ownerField: 'm' }, { kind: 'own', ownerField: 'owner_name' }, { kind: 'own', ownerField: 'other' }] } }), 'owner_name');
  assert.equal(e.recordOwnerField({ access: { rules: [{ kind: 'all' }] } }), undefined);
  assert.equal(e.recordOwnerField({}), undefined);
  assert.equal(e.recordOwnerField(undefined), undefined);
});

test('texts are filled at read time; only the four places, an empty value stays empty', () => {
  assert.equal(e.fillNotificationText('{actor} {action} {object} -> {state}', { actor: 'A', action: 'X', object: 'L', state: 'S' }), 'A X L -> S');
  assert.equal(e.fillNotificationText('{actor} -> {state}', { actor: 'A' }), 'A -> ');
  assert.equal(e.fillNotificationText('{phone} {actor}', { actor: 'A', phone: 'no' }), '{phone} A');
  assert.deepEqual([...e.NOTIFICATION_PARAMS], ['actor', 'object', 'action', 'state']);
});
