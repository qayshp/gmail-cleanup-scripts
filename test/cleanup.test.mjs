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
const routine = { id: 'routine', name: 'Cleanup/Automated/Routine notices' };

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
function load(project, rows = [], account = owner, mailboxLabels = labels) {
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
    Labels: { list: () => ({ labels: mailboxLabels }) },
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
    Utilities: {
      formatDate(date, timeZone, pattern) {
        assert.equal(pattern, 'yyyy-MM-dd');
        return new Intl.DateTimeFormat('en-CA', {
          timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        }).format(date);
      },
    },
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
    assert.equal(queries.length, git ? 4 : 3);
    assert.ok(queries.includes(git ? github + ' after:' + seconds(git - 3 * hour) : github));
    if (git) {
      const failures = queries.find(q => q.includes('subject:"run failed"'));
      assert.ok(failures?.includes('from:notifications@github.com'));
      assert.ok(failures.includes('after:' + seconds(git - 27 * hour)));
      assert.ok(failures.includes('before:' + (seconds(state.now - 24 * hour) + 1)));
    }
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

test('conflicting GitHub headers protect a message and identical duplicates are harmless', () => {
  const rows = ['actor', 'from', 'subject', 'same'].map(id =>
    mail(id, 'Your verification code', week, 'notifications@github.com', 'ci[bot]'));
  rows[0].payload.headers.push({ name: 'X-Github-Sender', value: 'human' });
  rows[1].payload.headers.push({ name: 'From', value: 'human@example.com' });
  rows[2].payload.headers.push({ name: 'Subject', value: 'Other subject' });
  rows[3].payload.headers.push({ name: 'X-Github-Sender', value: 'ci[bot]' });
  const { app, state } = load('archive', rows);
  app.archiveExpired();
  assert.deepEqual(state.modified, ['same']);
});

test('GitHub failures wait 24 hours for self and bots, while other and missing actors stay', () => {
  const sender = 'notifications@github.com';
  const run = '[team/project] Run failed: Tests - main (abc1234)';
  const pr = '[team/project] PR run failed: Tests - Fix example';
  const age = 24 * hour - 1;
  const rows = [
    mail('mine', run, age, sender, 'tester'),
    mail('bot', pr, age, sender, 'build[bot]'),
    mail('other', run, week, sender, 'someone'),
    mail('unknown', pr, week, sender),
    mail('comment', 'Re: [team/project] Example issue', 0, sender, 'tester'),
  ];
  const { state, app } = load('archive', rows);
  app.archiveExpired();
  assert.deepEqual(state.modified, ['comment']);
  state.now++;
  app.archiveExpired();
  assert.deepEqual(state.modified.sort(), ['bot', 'comment', 'mine']);
  assert.deepEqual(rows[0].labelIds, ['UNREAD', 'github']);
});

test('only the exact Sony and Todoist requests get the 24- and 72-hour delays', () => {
  const sony = 'sony@email03.account.sony.com';
  const todoist = 'no-reply@notify.todoist.com';
  const request = 'Request to Sign In with Passkey';
  const login = 'We noticed a new device logged in to your Todoist account';
  const { app, state } = load('archive', [
    mail('sony', request, 24 * hour - 1, sony),
    mail('todoist', login, 72 * hour - 1, todoist),
    mail('changed', 'Passkey Is Now Activated', week, sony),
    mail('unrelated', 'Do you want to keep your Todoist account?', week, todoist),
    mail('other-sender', request, week),
    mail('other-login', login, week),
    { ...mail('blocked', request, week, sony), snippet: 'We blocked a suspicious sign-in.' },
  ]);
  app.archiveExpired();
  assert.deepEqual(state.modified, []);
  state.now++;
  app.archiveExpired();
  assert.deepEqual(state.modified.sort(), ['sony', 'todoist']);
});

test('routine notices require opt-in, precise senders and subjects, and elapsed time', () => {
  const notices = [
    [48, 'donotreply@seattle.gov', 'Usage Notification Alert - SCL Peak kWh Per Day'],
    [48, 'donotreply@seattle.gov', 'Usage Notification Alert - SCL Peak kW Per Day'],
    [48, 'USPSInformeddelivery@email.informeddelivery.usps.com', 'Your Daily Digest for Sun, 12/30 is ready to view'],
    [48, 'USPSInformeddelivery@email.informeddelivery.usps.com', 'Your Mail Was Delivered Sun, Dec 30'],
    [72, 'AmericanExpress@welcome.americanexpress.com', 'Large Purchase Approved'],
    [72, 'capitalone@notification.capitalone.com', 'A new transaction was charged to your account'],
    [72, 'hi@t.greenfi.com', 'Your transfer has been successfully deposited'],
    [72, 'noreply@becualerts.org', 'You have received 1 large account deposit.'],
    [72, 'noreply@becualerts.org', 'You have incurred 1 large expense.'],
    [72, 'ppv@servicing.synchrony.com', 'You made a purchase with your PayPal Cashback World Mastercard®.'],
    [168, 'sourcesupport@seattleschools.org', '[FERPA] Progress Report From Example School'],
    [168, 'sourcesupport@seattleschools.org', '[FERPA] Detailed attendance report for Example P.'],
  ];
  const examples = notices.map(([delay, from, subject], i) => mail(String(i), subject, delay * hour - 1, from));
  const rows = [
    ...examples,
    mail('wrong', 'Large Purchase Approved', week),
    mail('due', 'Your credit card payment is due', week, notices[5][1]),
    mail('declined', 'Large Purchase Declined', week, notices[4][1]),
    mail('fraud', 'Fraud alert: Large Purchase Approved', week, notices[4][1]),
    { ...mail('action', 'Large Purchase Approved', week, notices[4][1]), snippet: 'Action required. Was this you?' },
    mail('reply', 'Re: [FERPA] Progress Report From Example School', week, notices[10][1]),
    mail('package', 'Your delivery requires action', week, notices[2][1]),
    { ...mail('star', notices[0][2], week, notices[0][1]), labelIds: ['INBOX', 'STARRED'] },
  ];
  const legacy = load('archive', rows);
  legacy.state.now++;
  legacy.app.archiveExpired();
  assert.deepEqual(legacy.state.modified, []);

  const { app, state, data, api } = load('archive', rows, owner, [...labels, routine]);
  const queries = [];
  const list = api.list;
  api.list = (user, options) => { queries.push(options.q.toLowerCase()); return list(user, options); };
  app.archiveExpired();
  assert.deepEqual(state.modified, []);
  for (const [delay, from] of notices) {
    const before = Math.floor((start - delay * hour) / 1000) + 1;
    assert.ok(queries.some(q => q.includes('from:' + from.toLowerCase()) && q.includes('before:' + before)), from);
  }
  const before = { ...data };
  state.now++;
  app.preview();
  assert.deepEqual(data, before);
  assert.deepEqual(state.modified, []);
  app.archiveExpired();
  assert.deepEqual(state.modified.sort(), examples.map(m => m.id).sort());
  for (const m of examples) assert.deepEqual(m.labelIds, ['UNREAD', 'routine']);
  examples[0].labelIds.push('INBOX');
  app.archiveExpired();
  assert.ok(examples[0].labelIds.includes('INBOX'));
});

test('agenda and single-trip changes expire at Pacific midnight even on a short DST day', () => {
  const calendar = 'calendar-notification@google.com';
  const metro = 'kcmetro-alerts@subscriptions.kingcounty.gov';
  const trip = 'Metro Transit Alert - RapidRide D Line trip to Ballard scheduled at 6:10 AM from Sample Stop (NB) ';
  const received = Date.UTC(2030, 2, 10, 8);
  const rows = [
    mail('agenda', 'Daily Agenda for Example as of 5am', 0, calendar),
    mail('cancel', trip + 'is not operating today.', 0, metro),
    mail('restore', trip + 'is restored and operating today.', 0, metro),
    mail('event', 'Invitation: Daily Agenda for Example as of 5am', 0, calendar),
    mail('detour', 'Metro Transit Alert - Extended detour starting today.', 0, metro),
  ].map(m => ({ ...m, internalDate: String(received) }));
  const { app, state, api } = load('archive', rows, owner, [...labels, routine]);
  api.list = (_, { q }) => ({
    messages: rows.filter(m => q.includes('from:' + m.payload.headers[0].value)).map(({ id }) => ({ id })),
  });
  state.now = received + 23 * hour - 1;
  app.archiveExpired();
  assert.deepEqual(state.modified, []);
  state.now++;
  app.archiveExpired();
  assert.deepEqual(state.modified.sort(), ['agenda', 'cancel', 'restore']);
});

test('a sub request is revisited after the class date, even when received weeks ago', () => {
  const sender = 'noreply@email.corepoweryoga.com';
  const request = 'New Sub Request for C1 - CorePower Yoga 1 on Tuesday, Jan 1 2030 1:30PM in Example - 123';
  const rows = [
    mail('past', request, week * 5, sender),
    mail('padded', request.replace('2030 ', '2030  '), week * 5, sender),
    mail('padded-future', request.replace('1 2030 ', '8 2030  '), week * 5, sender),
    mail('weekday', request.replace('Tuesday', 'Monday'), week * 5, sender),
    mail('future', request.replace('Jan 1 ', 'Jan 8 '), week * 5, sender),
    mail('invalid', request.replace('Jan 1 2030', 'Feb 30 2029'), week * 5, sender),
    mail('other', request, week * 5),
  ];
  const { app, state, api } = load('archive', rows, owner, [...labels, routine]);
  const queries = [];
  api.list = (_, { q }) => {
    queries.push(q);
    return q.includes(sender) ? { messages: rows.map(({ id }) => ({ id })) } : {};
  };
  const summaries = [];
  app.console = {log(line) { if (line.startsWith('{')) summaries.push(JSON.parse(line)); }};
  state.now = Date.UTC(2030, 0, 2, 8) - 1;
  app.archiveExpired();
  assert.deepEqual(state.modified, []);
  queries.length = 0;
  state.now++;
  app.archiveExpired();
  assert.ok(queries.some(q => q.includes(sender) && !q.includes('after:')));
  assert.deepEqual(state.modified, ['past', 'padded']);
  assert.equal(summaries.at(-1).dailyNoticeScan, '2030-01-02');
  app.archiveExpired();
  assert.equal(summaries.at(-1).dailyNoticeScan, undefined);
});

test('first-scan mode checks all six templates without touching other mail or writing in preview', () => {
  const matches = [
    ['Norton Security ALERT', 'Your Norton Account Has Been Suspended'],
    ["Sam'sClub", "Your Sam's Club Plus Membership has Expired - Renew for Just $9.99 Today!"],
    ['Paramount+', 'Membership Has Expiired ! Youur Accouunt Paramount+ Will-Be Removed Today'],
    ['Endurance Auto', 'Urgent: Lock In Your 2030 Endurance Pricing $300 OFF Ends Soon!'],
    ['Payment Declined', 'We Have To Suspend Your Account Today!'],
    ['Tester', 'Blocked. Your photos and videos will be deleted.'],
  ];
  const rows = [...matches, ['Payment Declined', 'Your payment was declined'],
    ['Paramount+', 'Youur Accouunt Paramount+ Will-Be Removed Today'],
  ].map(([name, subject], i) => ({
    ...mail(String(i), subject, 1000, name + ' <demo@unrelated.example>'), labelIds: ['SPAM'],
  }));
  const { app, state, data } = load('spam', rows);
  app.cleanSpam(); // Leave one waiting record and some previously unseen messages.
  for (let i = 1; i < matches.length; i++) delete data['spam7.' + i];
  data.SPAM_MODE = 'FIRST_SCAN';
  const before = { ...data };
  app.preview();
  assert.deepEqual(data, before);
  assert.deepEqual(state.deleted, []);
  app.cleanSpam();
  assert.deepEqual(state.deleted.sort(), matches.map((_, i) => String(i)));
  assert.equal(data['spam7.0'], undefined);
  assert.deepEqual(rows.map(m => m.id), ['6', '7']);
  assert.deepEqual(state.modified, []);
});

test('first-scan mode fails closed on stale reads, protections, bad dates and incomplete scans', () => {
  for (const change of [
    { labelIds: ['INBOX'] }, { labelIds: ['SPAM', 'Label_custom'] },
    { labelIds: ['SPAM', 'STARRED'] }, { labelIds: ['SPAM', 'IMPORTANT'] },
    { id: 'replaced' }, { historyId: '2' }, { threadId: 'other' },
    { internalDate: '0' }, { internalDate: String(start + 1) }, { internalDate: 'broken' },
    { payload: { ...spam().payload, parts: [{ mimeType: 'image/png', filename: 'photo.png' }] } },
    { payload: { ...spam().payload, headers: [] } },
  ]) {
    const { app, api, state, data } = load('spam', [spam()]);
    data.SPAM_MODE = 'FIRST_SCAN';
    const get = api.get;
    api.get = (user, id, opts) => ({
      ...get(user, id), ...(opts.format === 'full' ? change : {}),
    });
    app.cleanSpam();
    assert.deepEqual(state.deleted, []);
    assert.deepEqual(state.modified, []);
  }
  const conversation = load('spam', [spam(), { ...mail('reply', 'Re: sample'), threadId: 'sample' }]);
  conversation.data.SPAM_MODE = 'FIRST_SCAN';
  conversation.app.cleanSpam();
  assert.deepEqual(conversation.state.deleted, []);
  const { app, api, data, state } = load('spam', [spam()]);
  data.SPAM_MODE = 'first_scan';
  assert.throws(() => app.cleanSpam(), /SPAM_MODE/);
  data.SPAM_MODE = 'FIRST_SCAN';
  api.list = (_, opts) => {
    if (opts.pageToken) throw Error('incomplete');
    return { messages: [{ id: 'sample' }], nextPageToken: 'next' };
  };
  assert.throws(() => app.cleanSpam(), /incomplete/);
  assert.deepEqual(state.deleted, []);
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

test('new link and notice searches catch up once, respecting delays, expiry and warning text', () => {
  const colgate = 'noreply@colgate.com';
  const social = 'close_friend_updates@facebookmail.com';
  const renewal = 'no-reply@notify.onlyfans.com';
  const link = 'The download link will expire after 10 minutes.';
  const reminder = 'Your subscription will expire in 2 days. Enable Renewal';
  const rows = [
    {...mail('link', 'Colgate Download Your Data', 24*hour-1, colgate), snippet:link},
    {...mail('incident', 'Colgate Download Your Data', week, colgate), snippet:link+' Suspicious activity'},
    mail('other', 'Colgate Download Your Data', week, colgate),
    mail('post', '"Sample" by Example', week-1, social),
    mail('tag', 'Example was tagged in a post: "Sample"', week-1, social),
    mail('reply', 'Re: Example commented on a post', week, social),
    mail('warning', 'Security alert', week, social),
    {...mail('expire', 'Your Subscription Will Expire', week-1, renewal), snippet:reminder},
    {...mail('later', 'Your Subscription Will Expire', week, renewal), snippet:reminder.replace('2 days','30 days')},
    {...mail('payment', 'Your Subscription Will Expire', week, renewal), snippet:reminder+' Payment failed'},
  ];
  const {app,state,data,api}=load('archive',rows,owner,[...labels,routine]);
  const queries=[];
  api.list=(_, {q})=>{
    queries.push(q);
    return {messages:rows.filter(m=>q.includes('from:'+m.payload.headers[0].value) ||
      (q.includes('subject:colgate') && m.payload.headers[0].value===colgate)).map(({id})=>({id}))};
  };
  app.preview();
  assert.equal(data.linkNoticeScan,undefined);
  app.archiveExpired();
  assert.deepEqual(state.modified,[]);
  for(const sender of [social,renewal,colgate]) {
    assert.ok(queries.some(q=>q.includes('from:'+sender)&&!q.includes('after:')));
  }
  queries.length=0;
  state.now++;
  app.archiveExpired();
  assert.deepEqual(state.modified.sort(),['expire','link','post','tag']);
  assert.ok(!queries.some(q=>q.includes('from:'+social)&&!q.includes('after:')));
  assert.ok(rows[0].labelIds.includes('aged'));
  assert.ok(rows[3].labelIds.includes('routine'));
});

test('personalized Paramount variant rechecks cached misses and retains date and identity safeguards', () => {
  const subject='Hi tester , Youur Accouunt Paramount+ Will-Be Removed Today ✔️';
  const from='"Paramount+®" <demo@unrelated.example>';
  const sample=(id,title=subject,sender=from)=>({...mail(id,title,hour,sender),labelIds:['SPAM']});
  for (const mode of ['FIRST_SCAN','SEVEN_DAYS']) {
    const rows=[sample('match'),sample('wrong',subject.replace('tester','another')),
      sample('forward','Fwd: '+subject),sample('provider',subject,from.replace('unrelated.example','paramount.com')),
      {...sample('zero'),internalDate:'0'}, {...sample('star'),labelIds:['SPAM','STARRED']}];
    const {app,data,state}=load('spam',rows);
    data.SPAM_MODE=mode;
    data['spam7.match']='skip';
    app.preview();
    assert.equal(data['spam7.match'],'skip');
    app.cleanSpam();
    assert.equal(data['spam7.wrong'],'skip:2');
    if(mode==='SEVEN_DAYS') {
      assert.deepEqual(state.deleted,[]);
      state.now+=week;
      app.cleanSpam();
    }
    assert.deepEqual(state.deleted,['match']);
  }
});
