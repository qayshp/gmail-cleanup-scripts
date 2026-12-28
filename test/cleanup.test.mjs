import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const hour = 3_600_000;
const week = 168 * hour;
const start = Date.UTC(2030, 0, 1);
const owner = 'tester@example.com';
const labels = [
  { id: 'aged', name: 'Cleanup/Automated/Expired codes and sign-ins' },
  { id: 'github', name: 'Cleanup/Automated/GitHub automation' },
];

function mail(id, subject, age = 0, from = 'demo@example.com', actor = '') {
  const headers = { From: from, Subject: subject, 'X-GitHub-Sender': actor };
  return {
    id, threadId: id, historyId: '1', internalDate: String(start - age),
    labelIds: ['INBOX', 'UNREAD'], snippet: 'Synthetic fixture',
    payload: {
      mimeType: 'text/plain',
      headers: Object.entries(headers).map(([name, value]) => ({ name, value })),
    },
  };
}

function spam(id = 'sample') {
  const m = mail(id, 'Locked demo archive. Your photos and videos will be removed.',
    2 * week, 'Tester <demo@example.org>');
  return { ...m, labelIds: ['SPAM', 'UNREAD'] };
}

// Deliberately return extra search matches. The scripts must recheck each
// message. This harness has no network, Apps Script session or real clock.
function load(project, rows = [], account = owner) {
  const state = { now: start, deleted: [], modified: [] };
  const data = { OWNER_EMAIL: owner, GITHUB_USERNAME: 'tester' };
  const props = {
    getProperty: key => data[key] ?? null,
    getProperties: () => ({ ...data }),
    setProperty: (key, value) => { data[key] = value; },
    setProperties: values => Object.assign(data, values),
    deleteProperty: key => { delete data[key]; },
  };
  const find = id => rows.find(m => m.id === id);
  const Users = {
    getProfile: () => ({ emailAddress: account }),
    Labels: { list: () => ({ labels }) },
    Threads: { get: (_, id) => ({ messages: rows.filter(m => m.threadId === id) }) },
    Messages: {
      list: () => ({ messages: rows.map(({ id }) => ({ id })) }),
      get: (_, id) => structuredClone(find(id)),
      modify(change, _, id) {
        const m = find(id);
        m.labelIds = m.labelIds.filter(l => !change.removeLabelIds.includes(l));
        m.labelIds.push(...change.addLabelIds);
        state.modified.push(id);
        return structuredClone(m);
      },
      remove(_, id) {
        const m = find(id);
        assert.ok(m.labelIds.includes('SPAM'));
        state.deleted.push(id);
        rows.splice(rows.indexOf(m), 1);
      },
    },
  };
  const context = vm.createContext({
    Date: class extends Date { static now() { return state.now; } },
    Gmail: { Users },
    PropertiesService: { getScriptProperties: () => props },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  });
  const file = new URL('../' + project + '/Code.gs', import.meta.url);
  vm.runInContext(readFileSync(file, 'utf8'), context, { filename: project + '/Code.gs' });
  return { state, app: context, data, api: Users.Messages };
}

test('both built-in test sets pass and both projects reject a different mailbox', () => {
  for (const [project, check] of [['archive', 'checkRules_'], ['spam', 'selfTest_']]) {
    const { app } = load(project, [], 'someone@example.com');
    app[check]();
    assert.throws(() => app.preview(), /account|mailbox|owner/i);
  }
});

test('archive respects exact ages, stars, read status, and manual restores', () => {
  const code = mail('code', 'Your verification code', 24 * hour - 1);
  const login = mail('login', 'New login from demo', 72 * hour - 1);
  const star = mail('star', 'Your verification code', week);
  star.labelIds.push('STARRED');
  const { app, state } = load('archive', [code, login, star]);
  app.archiveExpired();
  assert.deepEqual(state.modified, []);
  state.now++;
  app.preview();
  assert.deepEqual(state.modified, []);
  app.archiveExpired();
  assert.deepEqual(code.labelIds, ['UNREAD', 'aged']);
  assert.deepEqual(login.labelIds, ['UNREAD', 'aged']);
  code.labelIds.push('INBOX');
  app.archiveExpired();
  assert.deepEqual(state.modified, ['code', 'login']);
  assert.ok(code.labelIds.includes('INBOX'));
});

test('one GitHub thread keeps human and unattributed messages, even with a code-like title', () => {
  const rows = ['tester', 'demo[bot]', 'another-user', ''].map((actor, i) => ({
    ...mail(String(i), 'Your verification code', week, 'notifications@github.com', actor),
    threadId: 'same',
  }));
  const { app, state } = load('archive', rows);
  app.archiveExpired();
  assert.deepEqual(state.modified, ['0', '1']);
  assert.deepEqual(rows.map(m => m.labelIds.includes('INBOX')), [false, false, true, true]);
});

test('seven days start at observation, preview is inert, deletion is direct and once only', () => {
  const { app, state, data } = load('spam', [spam()]);
  const before = { ...data };
  app.preview();
  assert.deepEqual(data, before);
  app.cleanSpam();
  state.now += week - 1;
  app.cleanSpam();
  state.now++;
  app.preview();
  assert.deepEqual(state.deleted, []);
  app.cleanSpam();
  app.cleanSpam();
  assert.deepEqual(state.deleted, ['sample']);
  assert.deepEqual(state.modified, []);
});

test('a version change restarts the entire wait', () => {
  const m = spam();
  const { app, state } = load('spam', [m]);
  app.cleanSpam();
  state.now += week;
  m.historyId = '2';
  app.cleanSpam();
  state.now += week - 1;
  app.cleanSpam();
  assert.deepEqual(state.deleted, []);
  state.now++;
  app.cleanSpam();
  assert.deepEqual(state.deleted, [m.id]);
});

test('final read catches a rescue or new protection between list and delete', () => {
  for (const labels of [['INBOX'], ['SPAM', 'STARRED'], ['SPAM', 'Label_42']]) {
    const { app, state, api } = load('spam', [spam()]);
    app.cleanSpam();
    state.now += week;
    const get = api.get;
    api.get = (user, id, options) => {
      const m = get(user, id);
      if (options.format === 'full') m.labelIds = labels;
      return m;
    };
    app.cleanSpam();
    assert.deepEqual(state.deleted, []);
  }
});

test('leaving Spam clears the timer even if an old message later comes back', () => {
  const original = spam();
  const rows = [original];
  const { state, app } = load('spam', rows);
  app.cleanSpam();
  rows.pop();
  state.now += 2 * hour;
  app.cleanSpam();
  rows.push(original);
  state.now += week;
  app.cleanSpam();
  assert.deepEqual(state.deleted, []);
  state.now += week;
  app.cleanSpam();
  assert.deepEqual(state.deleted, [original.id]);
});

test('multi-message conversation, attachment and personal label each prevent deletion', () => {
  const attachment = spam('attachment');
  attachment.payload.parts = [{ mimeType: 'text/plain', filename: 'note.txt' }];
  const protectedMail = spam('label');
  protectedMail.labelIds.push('Label_private');
  const reply = mail('new-reply', 'Re: thread');
  reply.threadId = 'thread';
  const { app, state } = load('spam', [attachment, protectedMail, spam('thread'), reply]);
  app.cleanSpam();
  state.now += week;
  app.cleanSpam();
  assert.deepEqual(state.deleted, []);
  assert.deepEqual(state.modified, []);
});

test('public projects fail closed on missing configuration', () => {
  for (const project of ['archive', 'spam']) {
    const { app, data } = load(project);
    delete data.OWNER_EMAIL;
    assert.throws(() => app.preview(), /OWNER_EMAIL/);
  }
  const { app, data } = load('archive');
  delete data.GITHUB_USERNAME;
  assert.throws(() => app.preview(), /GITHUB_USERNAME/);
});

test('the full-mail scope is isolated to the spam manifest', () => {
  for (const [project, scope] of [
    ['archive', 'https://www.googleapis.com/auth/gmail.modify'],
    ['spam', 'https://mail.google.com/'],
  ]) {
    const path = new URL('../' + project + '/appsscript.json', import.meta.url);
    const manifest = JSON.parse(readFileSync(path, 'utf8'));
    assert.deepEqual(manifest.oauthScopes, [scope]);
    assert.deepEqual(manifest.dependencies.enabledAdvancedServices, [
      { userSymbol: 'Gmail', serviceId: 'gmail', version: 'v1' },
    ]);
  }
});
