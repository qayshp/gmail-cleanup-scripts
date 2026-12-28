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

test('archive searches both age windows and resumes from separate checkpoints with overlap', () => {
  const { app, state, data, api } = load('archive');
  const queries = [];
  api.list = (_, { q }) => { queries.push(q); return {}; };
  const seconds = ms => Math.floor(ms / 1000);
  const scope = 'in:inbox -is:starred ';
  const github = scope + 'from:notifications@github.com';
  function checkSearches(last, git) {
    assert.equal(queries.length, 3);
    assert.ok(queries.includes(git ? github + ' after:' + seconds(git - 3 * hour) : github));
    for (const delay of [24, 72]) {
      const after = seconds(last - (delay + 3) * hour);
      const before = seconds(state.now - delay * hour) + 1;
      const prefix = scope + 'after:' + after + ' before:' + before + ' {';
      const q = queries.find(query => query.startsWith(prefix));
      assert.ok(q?.endsWith('}'), 'missing search for ' + delay + ' hours');
      const terms = new Set(q.slice(prefix.length, -1).match(/subject:"[^"]+"|\S+/g));
      for (const subject of ['code', 'passcode', 'sign', 'login', 'signin', 'signon', 'device',
        'authentication', 'security', 'verify', 'claude', 'colgate', '"new text message"']) {
        assert.ok(terms.has('subject:' + subject), subject);
      }
      assert.ok(terms.has('from:noreply-accounts@google.com'));
      assert.ok(terms.has('from:noreply-maps-timeline@google.com'));
    }
    queries.length = 0;
  }
  app.preview();
  checkSearches(start - week);
  assert.equal(data.lastSuccess, undefined);
  assert.equal(data.githubSuccess, undefined);
  data.lastSuccess = String(start - 9 * hour + 700);
  data.githubSuccess = String(start - 2 * hour + 800);
  state.now += 900;
  app.archiveExpired();
  checkSearches(start - 9 * hour + 700, start - 2 * hour + 800);
  assert.equal(data.lastSuccess, String(state.now));
  assert.equal(data.githubSuccess, String(state.now));
});

test('archive follows each search to the last page and reads overlapping IDs once', () => {
  const maps = mail('maps', 'Your Timeline settings', 72 * hour, 'noreply-maps-timeline@google.com');
  maps.snippet = 'You recently signed into a new smartphone.';
  const { app, api, state } = load('archive', [
    mail('code', 'Your verification code', 24 * hour), maps,
    mail('bot', 'Build', 0, 'notifications@github.com', 'demo[bot]'),
  ]);
  const reads = [];
  const get = api.get;
  api.get = (user, id) => { reads.push(id); return get(user, id); };
  const lastPages = [];
  const loginWindow = 'before:' + ((start - 72 * hour) / 1000 + 1);
  api.list = (_, { q, pageToken }) => {
    const id = q.includes('from:notifications@github.com') ? 'bot' :
      q.includes(loginWindow) ? 'maps' : 'code';
    if (!pageToken) return { messages: [{ id: 'code' }], nextPageToken: 'next-' + id };
    assert.equal(pageToken, 'next-' + id);
    lastPages.push(id);
    return { messages: [{ id }] };
  };
  app.archiveExpired();
  assert.deepEqual(lastPages.sort(), ['bot', 'code', 'maps']);
  assert.deepEqual(reads.sort(), ['bot', 'code', 'maps']);
  assert.deepEqual(state.modified.sort(), ['bot', 'code', 'maps']);
});

test('a failed final GitHub page leaves all archive candidates and checkpoints untouched', () => {
  const { app, api, state, data } = load('archive', [mail('code', 'Your verification code', 24 * hour)]);
  data.lastSuccess = String(start - hour);
  data.githubSuccess = String(start - 2 * hour);
  const before = { ...data };
  api.list = (_, { q, pageToken }) => {
    if (pageToken === 'last') throw Error('page failed');
    if (q.includes('from:notifications@github.com')) return { nextPageToken: 'last' };
    return { messages: [{ id: 'code' }] };
  };
  assert.throws(() => app.archiveExpired(), /page failed/);
  assert.deepEqual(state.modified, []);
  assert.deepEqual(data, before);
});

test('incident warnings override codes, forwarded texts and routine sign-ins', () => {
  const code = 'Your verification code';
  const voice = 'voice-noreply@google.com';
  const sms = 'New text message from sample';
  const rows = [
    ['blocked', code, 'We blocked a suspicious sign-in.'],
    ['failed', code, 'Your login attempt failed.'],
    ['locked', code, 'Your account was locked.'],
    ['locked-active', code, 'We temporarily locked your account.'],
    ['locked-space', code, 'Account\u00a0locked.'],
    ['blocked-contraction', code, 'We’ve blocked an attempt to sign in to your account.'],
    ['compromised', code, 'Your account has been compromised.'],
    ['unauthorized', code, 'We detected unauthorized access to your account.'],
    ['unusual', code, 'Unusual activity detected.'],
    ['suspicious', code, 'Suspicious sign‑in detected.'],
    ['sms-warning', sms, 'Your code is 123456. Failed login attempt.', voice],
    ['login-warning', 'New sign-in', 'Sign-in was blocked.'],
    ['ordinary', code, 'If you didn’t request this code, ignore this email.'],
    ['sms-code', sms, 'Your verification code is 123456.', voice],
    ['login', 'New sign-in', 'You signed in on a new device.'],
  ].map(([id, subject, snippet, sender]) => ({
    ...mail(id, subject, 72 * hour, sender), snippet,
  }));
  const { app, state } = load('archive', rows);
  app.preview();
  assert.deepEqual(state.modified, []);
  app.archiveExpired();
  assert.deepEqual(state.modified.sort(), ['login', 'ordinary', 'sms-code']);
  for (const m of rows.filter(m => !state.modified.includes(m.id))) {
    assert.deepEqual(m.labelIds, ['INBOX', 'UNREAD']);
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

test('an incomplete Spam listing cannot prune timers or delete first-page matches', () => {
  const { app, api, state, data } = load('spam', [spam('first'), spam('last')]);
  app.cleanSpam();
  state.now += week;
  const before = { ...data };
  let fail = true;
  api.list = (_, { q, labelIds, includeSpamTrash, pageToken }) => {
    assert.equal(q, 'in:spam -has:attachment -is:starred');
    assert.deepEqual([...labelIds], ['SPAM']);
    assert.equal(includeSpamTrash, true);
    if (!pageToken) return { messages: [{ id: 'first' }], nextPageToken: 'next' };
    assert.equal(pageToken, 'next');
    if (fail) throw Error('page failed');
    return { messages: [{ id: 'first' }, { id: 'last' }] };
  };
  assert.throws(() => app.cleanSpam(), /page failed/);
  assert.deepEqual(state.deleted, []);
  assert.deepEqual(data, before);
  fail = false;
  app.cleanSpam();
  assert.deepEqual(state.deleted.sort(), ['first', 'last']);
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
