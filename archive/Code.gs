/** Personal Gmail. Run preview first, then schedule archiveExpired hourly.
 * Restore with Move to Inbox and leave the cleanup label attached.
 * A star protects a message. No message contents or codes are logged.
 */
const SETTINGS = {
  githubLabel: 'Cleanup/Automated/GitHub automation',
  label: 'Cleanup/Automated/Expired codes and sign-ins',
  noticeLabel: 'Cleanup/Automated/Routine notices',
  hours: {codes: 24, logins: 72}
};
const HOUR = 3600000;
const FAILURE_HOURS = 24;

// Creating the recovery label opts this mailbox into these additional rules.
// Use the same sender table to build the Gmail searches and classify each hit.
const NOTICES = [
  [48, 'donotreply@seattle.gov', /^Usage Notification Alert - SCL Peak kWh? Per Day$/i],
  [48, 'uspsinformeddelivery@email.informeddelivery.usps.com', /^Your (?:Daily Digest for [a-z]{3}, \d{1,2}\/\d{1,2} is ready to view|Mail Was Delivered [a-z]{3}, [a-z]{3} \d{1,2})$/i],
  [72, 'americanexpress@welcome.americanexpress.com', /^Large Purchase Approved$/i],
  [72, 'capitalone@notification.capitalone.com', /^A new transaction was charged to your account$/i],
  [72, 'noreply@becualerts.org', /^You have (?:received 1 large account deposit|incurred 1 large expense)\.$/i],
  [72, 'hi@t.greenfi.com', /^Your transfer has been successfully deposited$/i],
  [72, 'ppv@servicing.synchrony.com', /^You made a purchase with your PayPal Cashback World Mastercard®\.$/i],
  [168, 'close_friend_updates@facebookmail.com', /^(?:Update for you (?:about|from) .+|".+" (?:by|in a post with) .+|[^:]+: ".+"|.+ (?:commented on|was tagged in) a post.*)$/i],
  [168, 'no-reply@notify.onlyfans.com', /^Your Subscription Will Expire$/i, /\bwill expire in 2 days\. Enable Renewal\b/i],
  [168, 'sourcesupport@seattleschools.org', /^\[FERPA\] (?:Detailed attendance report for .+|Progress Report From .+)$/i],
  ['day', 'calendar-notification@google.com', /^Daily Agenda for .+ as of (?:1[0-2]|[1-9])(?::[0-5]\d)?\s*[ap]m$/i],
  ['day', 'kcmetro-alerts@subscriptions.kingcounty.gov', /^Metro Transit Alert - .+ trip to .+ scheduled at \d{1,2}:\d{2} [AP]M from .+ is (?:not operating|restored and operating) today\.$/i],
  ['class', 'noreply@email.corepoweryoga.com', /^New Sub Request for .+ on (\w+), (\w{3}) (\d{1,2}) (\d{4}) (?:1[0-2]|[1-9]):[0-5]\d[AP]M in .+ - \d+$/i]
];

function pacificDay_(ms) {
  return Utilities.formatDate(new Date(ms), 'America/Los_Angeles', 'yyyy-MM-dd');
}

// A request may arrive months in advance. Validate the weekday and reject rolled dates.
function classDay_(match) {
  const [, weekday, mon, day, year] = match;
  const month = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(mon.toLowerCase());
  const date = new Date(Date.UTC(+year, month, +day));
  if (month < 0 || date.getUTCFullYear() !== +year || date.getUTCMonth() !== month ||
      date.getUTCDate() !== +day ||
      date.getUTCDay() !== 'sunday monday tuesday wednesday thursday friday saturday'.split(' ').indexOf(weekday.toLowerCase())) return '';
  return date.toISOString().slice(0, 10);
}

function noticeDue_(rule, subject, snippet, received, now, today) {
  if (!(received > 0 && received <= now)) return false;
  const [delay, , pattern, detail] = rule;
  if (/^(?:re|fw|fwd):/i.test(subject.trim())) return false;
  if (detail && !detail.test(snippet)) return false;
  // Class requests can pad the day or time with a second space in the raw header.
  const title = delay === 'class' ? subject.trim().replace(/\s+/g, ' ') : subject.trim();
  const match = title.match(pattern);
  if (!match || incident_((subject + ' ' + snippet).toLowerCase()) ||
      /\b(?:fraud|declined|denied|failed|blocked|suspicious|unauthorized|unusual|overdue|past due|action (?:required|needed))\b/i.test(subject + ' ' + snippet)) return false;
  if (typeof delay === 'number') return now - received >= delay * HOUR;
  const day = delay === 'class' ? classDay_(match) : pacificDay_(received);
  return !!day && day < today;
}

function windowQuery_(last, now, hours, terms) {
  const start = Math.floor((last - (hours + 3) * HOUR) / 1000);
  const end = Math.floor((now - hours * HOUR) / 1000) + 1;
  return 'in:inbox -is:starred after:' + start + ' before:' + end + ' ' + terms;
}

function noticeQueries_(last, now, scanDays) {
  const groups = new Map();
  for (const [delay, sender] of NOTICES) {
    const key = typeof delay === 'number' ? delay : 'calendar';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push('from:' + sender);
  }
  const queries = [];
  for (const [delay, senders] of groups) {
    const terms = '{' + senders.join(' ') + '}';
    if (delay === 'calendar') {
      // Once per Pacific date, revisit even old requests for newly elapsed classes.
      if (scanDays) queries.push('in:inbox -is:starred ' + terms);
    } else queries.push(windowQuery_(last, now, delay, terms));
  }
  return queries;
}

// Keep personal configuration in Apps Script Project Settings > Script properties.
function ownerEmail_() {
  const owner = (PropertiesService.getScriptProperties().getProperty('OWNER_EMAIL') || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(owner)) throw Error('Set OWNER_EMAIL to the primary mailbox address');
  return owner;
}

function githubUsername_() {
  const username = (PropertiesService.getScriptProperties().getProperty('GITHUB_USERNAME') || '').trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(username) || username.includes('--')) {
    throw Error('Set GITHUB_USERNAME to a GitHub login without the @ prefix');
  }
  return username;
}

function preview() {
  checkRules_();
  runArchive_(false);
}

function archiveExpired() {
  checkRules_();
  runArchive_(true);
}

function runArchive_(apply) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return;
  try {
    const owner = ownerEmail_();
    const username = githubUsername_();
    if (gmailCall_(() => Gmail.Users.getProfile('me')).emailAddress.toLowerCase() !== owner) throw Error('Unexpected mailbox');
    const allLabels = gmailCall_(() => Gmail.Users.Labels.list('me')).labels;
    const label = allLabels.find(l => l.name === SETTINGS.label);
    const githubLabel = allLabels.find(l => l.name === SETTINGS.githubLabel);
    const noticeLabel = allLabels.find(l => l.name === SETTINGS.noticeLabel);
    if (!label || !githubLabel) throw Error('Missing cleanup label');
    const props = PropertiesService.getScriptProperties();
    const now = Date.now();
    // First run also checks the previous week. Overlap each window and catch up after interruptions.
    const last = Number(props.getProperty('lastSuccess')) || now - 7 * 24 * HOUR;
    const ids = new Set();
    const queries = [];
    for (const delay of Object.values(SETTINGS.hours)) {
      queries.push(windowQuery_(last, now, delay,
        '{subject:code subject:passcode subject:sign subject:login subject:signin subject:signon subject:device subject:authentication subject:security subject:verify subject:claude subject:colgate subject:"new text message" from:noreply-accounts@google.com from:noreply-maps-timeline@google.com}'));
    }
    // First pass checks the current inbox. Later runs pick up new GitHub mail hourly.
    const lastGit = Number(props.getProperty('githubSuccess'));
    queries.push('in:inbox -is:starred from:notifications@github.com' +
      (lastGit ? ' after:' + Math.floor((lastGit - 3 * HOUR) / 1000) : ''));
    // A failure left visible today must be found again after the recent-mail window closes.
    if (lastGit) queries.push(windowQuery_(lastGit, now, FAILURE_HOURS, 'from:notifications@github.com subject:"run failed"'));
    const today = noticeLabel ? pacificDay_(now) : '';
    const dailyScan = noticeLabel && props.getProperty('noticeDay') !== today;
    if (noticeLabel) {
      // Revisit older examples once without widening the general age windows.
      if (!props.getProperty('linkNoticeScan')) {
        queries.push('in:inbox -is:starred from:noreply@colgate.com subject:"Colgate Download Your Data"',
                     'in:inbox -is:starred {from:close_friend_updates@facebookmail.com from:no-reply@notify.onlyfans.com}');
      }
      const lastNotice = Number(props.getProperty('noticeSuccess')) || now - 7 * 24 * HOUR;
      queries.push(...noticeQueries_(lastNotice, now, dailyScan));
    }
    for (const q of queries) {
      let token;
      do {
        const opts = {q: q, maxResults: 500};
        if (token) opts.pageToken = token;
        const page = gmailCall_(() => Gmail.Users.Messages.list('me', opts));
        for (const m of page.messages || []) ids.add(m.id);
        token = page.nextPageToken;
      } while (token);
    }
    const totals = {live: apply, checked: ids.size, codes: 0, logins: 0, github: 0, notices: 0};
    for (const id of ids) {
      const msg = gmailCall_(() => Gmail.Users.Messages.get('me', id, {
        format: 'metadata', metadataHeaders: ['From', 'Subject', 'X-GitHub-Sender', 'X-Github-Sender'],
        fields: 'id,internalDate,labelIds,snippet,payload/headers'
      }));
      const labels = msg.labelIds || [];
      if (!labels.includes('INBOX') || [label.id, githubLabel.id, noticeLabel && noticeLabel.id, 'STARRED', 'SPAM', 'TRASH', 'DRAFT', 'SENT'].some(x => labels.includes(x))) continue;
      const headers = (msg.payload || {}).headers || [];
      // Gmail can return identical headers for both requested spellings. Never guess between conflicting values.
      const header = key => {
        const values = new Set(headers.filter(h => h.name.toLowerCase() === key).map(h => h.value || ''));
        return values.size > 1 ? null : (values.values().next().value || '');
      };
      const from = header('from'), subject = header('subject'), received = Number(msg.internalDate);
      const senderHeader = header('x-github-sender');
      if (!from || !subject || senderHeader === null) continue;
      const actor = github_(from, senderHeader, username);
      if (actor === 'keep') continue;
      if (actor && /^\[[^\]\s]+\/[^\]\s]+\] (?:PR )?run failed:/i.test(subject.trim()) &&
          !(received > 0 && now - received >= FAILURE_HOURS * HOUR)) continue;
      // GitHub decisions use headers only. For other candidates use the Gmail preview, never the full body.
      let snippet = msg.snippet || '';
      if (!actor && !snippet) {
        snippet = gmailCall_(() => Gmail.Users.Messages.get('me', id, {format: 'full', fields: 'snippet'})).snippet || '';
      }
      let kind = actor;
      if (!actor) {
        const sender = address_(from);
        const rule = NOTICES.find(([, address]) => address === sender);
        if (rule) {
          if (!noticeLabel || !noticeDue_(rule, subject, snippet, received, now, today)) continue;
          kind = 'notices';
        } else {
          kind = kind_(from, subject, snippet);
          if (!due_(kind, received, now)) continue;
        }
      }
      const target = kind === 'github' ? githubLabel : kind === 'notices' ? noticeLabel : label;
      if (apply) {
        const updated = gmailCall_(() => Gmail.Users.Messages.modify({addLabelIds: [target.id], removeLabelIds: ['INBOX']}, 'me', id));
        if (updated.labelIds.includes('INBOX') || !updated.labelIds.includes(target.id)) throw Error('Could not verify archive');
      }
      totals[kind]++;
    }
    if (apply) {
      const checkpoint = {lastSuccess: String(now), githubSuccess: String(now)};
      if (noticeLabel) Object.assign(checkpoint, {noticeDay: today, noticeSuccess: String(now), linkNoticeScan: '1'});
      props.setProperties(checkpoint);
    }
    if (dailyScan) totals.dailyNoticeScan = today;
    console.log(JSON.stringify(totals));
  } finally {
    lock.releaseLock();
  }
}

function due_(kind, received, now) {
  return !!kind && received > 0 && now - received >= SETTINGS.hours[kind] * HOUR;
}


// Reads and label updates are idempotent. A failed run leaves the time windows open.
function gmailCall_(operation) {
  for (let n = 0; ; n++) {
    try {
      return operation();
    } catch (e) {
      if (n >= 4 || !/quota exceeded|rate limit|userRateLimitExceeded|backend error|too many requests|service unavailable|try again/i.test(String(e))) throw e;
      Utilities.sleep(5000 * Math.pow(2, n) + Math.floor(Math.random() * 750));
    }
  }
}

// Explicit incident language takes precedence over all code and sign-in matches.
function incident_(text) {
  const t = text.replace(/\s+/g, ' ').replace(/&#39;|’/g, "'");
  return /\b(?:unusual|suspicious|unauthorized) (?:activity|access|sign[ -]?in|log[ -]?in)/.test(t) ||
    /\bwe(?:'ve| have)? (?:temporarily )?blocked\b/.test(t) ||
    /\b(?:blocked|failed|denied) (?:sign[ -]?in|log[ -]?in)/.test(t) ||
    /\b(?:sign[ -]?in|log[ -]?in)(?: attempt)? (?:was |is |has been )?(?:blocked|failed|denied)/.test(t) ||
    /\b(?:account (?:was |is |has been )?(?:temporarily )?(?:locked|compromised)|locked your account)\b/.test(t);
}

function address_(from) {
  return (from.match(/<([^<>]+)>\s*$/) || [null, from])[1].trim().toLowerCase();
}

function kind_(from, subject, snippet) {
  const a = address_(from);
  const s = subject.trim().toLowerCase().replace(/[‐‑–—]/g, '-');
  const h = snippet.toLowerCase().replace(/[‐‑–—]/g, '-');
  if (incident_(s) || incident_(h)) return '';
  // Only the request uses an expiring link. Passkey enrollment and change alerts stay visible.
  if (a === 'sony@email03.account.sony.com' && s === 'request to sign in with passkey' &&
      !/passkey (?:was |has been |is )?(?:added|removed|changed|activated|deleted)|(?:added|removed|changed|activated|deleted) (?:a |your )?passkey/.test(h)) return 'codes';
  if (/^(re|fwd?|aw):|unusual|suspicious|breach|compromised|blocked|fraud|failed|denied|action (required|needed)|recover|password (reset|change)|passkey|security key|signed you out/.test(s)) return '';
  if (a === 'noreply@colgate.com' && s === 'colgate download your data' &&
      h.includes('download link will expire after 10 minutes')) return 'codes';
  if (a === 'no-reply@notify.todoist.com' && s === 'we noticed a new device logged in to your todoist account') return 'logins';
  const sms = a === 'voice-noreply@google.com' || a.endsWith('@txt.voice.google.com');
  const code = /(?:verification|one[ -]time|security|login|log in|sign[ -]?in|confirmation|authentication|access|temporary|verify|profile|email) (?:pass ?)?code\b|\bpasscode\b|log in with code|never ask you for this code/;
  if (sms && /^new text message/.test(s)) {
    return code.test(h) || /(?:your|use|share this|xfinity) code\b/.test(h) ? 'codes' : '';
  }
  if (/\b(?:gift card|coupon|discount|promo|redeem|off your|tracking|subscription|don't share your|how to|deal|sale)\b/.test(s)) return '';
  if ((code.test(s) && /(?:^your |^here |^log in with|^workday |^\[|^mychart | is your |^\d|verification code|passcode|sign[ -]?in code|login code|one[ -]time code)/.test(s)) ||
      (a === 'james@mail.freebuff.app' && / is your freebuff code$/.test(s)) ||
      (a === 'security-noreply@linkedin.com' && s.endsWith('please verify your new device')) ||
      (a.endsWith('@mail.anthropic.com') && s.startsWith('your secure link to claude is here')) ||
      (a === 'noreply@colgate.com' && s === 'connect with colgate connect in one click') ||
      (a === 'noreply@molinahealthcare.com' && s.endsWith('new authentication request') && code.test(h)) ||
      (a === 'security@mail.instagram.com' && s === 'verify your profile' && h.includes('following code'))) return 'codes';
  if (a === 'noreply-accounts@google.com' && s.startsWith('you shared some google account data with ') && h.includes('you used sign in with google')) return 'logins';
  if (/^security alert$/.test(s)) {
    return (a === 'no-reply@accounts.google.com' && /new sign-in/.test(h)) ||
      (a === 'homedepot@order.homedepot.com' && h.includes('did you sign in')) ? 'logins' : '';
  }
  if (a === 'noreply-maps-timeline@google.com' && h.includes('recently signed into a new smartphone')) return 'logins';
  if (a === 'team@capy.ai' && s.startsWith('new device enrolled:') && h.includes('just signed in')) return 'logins';
  return /^(?:security alert: signon from new device|chase security alert: you signed in with a new device|(?:amazon|goodreads)\.com: sign-in|new (?:xfinity |device )?(?:sign[ -]?in|log[ -]?in)(?:$| to | from | detected| and authentication)|new device signed in(?:to)? |we noticed a new login|new license express for individuals device login|details about your recent sign-in|your apple account was used to sign in to icloud|unrecognized device signed in to |your account was accessed from a new device)/.test(s) ? 'logins' : '';
}

// GitHub 'author' is a reason for delivery, not the identity of the commenter.
// Return 'keep' on missing or other actors, even if an issue title resembles an alert.
function github_(from, sender, username = githubUsername_()) {
  const address = address_(from);
  if (address !== 'notifications@github.com') return '';
  const actor = sender.trim().toLowerCase();
  return actor === username || /^[a-z0-9][a-z0-9-]*\[bot\]$/.test(actor) ? 'github' : 'keep';
}

function checkRules_() {
  const cases = [
    ['noreply@colgate.com', 'Colgate Download Your Data', 'Download link will expire after 10 minutes.', 'codes'],
    ['noreply@colgate.com', 'Colgate Download Your Data', 'Export requested', ''],
    ['sony@email03.account.sony.com', 'Request to Sign In with Passkey', '', 'codes'],
    ['sony@email03.account.sony.com', 'Passkey Is Now Activated', '', ''],
    ['no-reply@notify.todoist.com', 'We noticed a new device logged in to your Todoist account', '', 'logins'],
    ['no-reply@notify.todoist.com', 'Do you want to keep your Todoist account?', '', ''],
    ['example@otp.workday.com', 'Workday Login Passcode: example', '', 'codes'],
    ['example@otp.workday.com', 'Security Alert: Signon from New Device', '', 'logins'],
    ['noreply@tm.openai.com', 'New sign-in to your OpenAI account', '', 'logins'],
    ['noreply@tm.openai.com', 'We signed you out after detecting unusual activity', '', ''],
    ['no-reply@accounts.google.com', 'Security alert', 'A new sign-in on desktop', 'logins'],
    ['no-reply@accounts.google.com', 'Security alert', 'New passkey added', ''],
    ['voice-noreply@google.com', 'New text message from sample', 'Your verification code is private', 'codes'],
    ['voice-noreply@google.com', 'New text message from sample', 'Your code is 123456. Your account is locked.', ''],
    ['alerts@example.com', 'Your verification code', 'We blocked a suspicious sign-in', ''],
    ['alerts@example.com', 'Your verification code', 'If you did not request this code, ignore this email.', 'codes'],
    ['noreply-maps-timeline@google.com', 'Your Timeline', 'You recently signed into a new smartphone', 'logins'],
    ['noreply-maps-timeline@google.com', 'Your Timeline', 'Your monthly summary is ready', ''],
    ['voice-noreply@google.com', 'New text message from sample', 'Can you call tomorrow?', ''],
    ['support@example.com', 'Re: Verification code', '', ''],
    ['orders@example.com', 'Your gift card code', '', ''],
    ['alerts@example.com', 'New sign-in blocked', '', '']
  ];
  for (const [a,s,h,want] of cases) if (kind_(a,s,h) !== want) throw Error('Classification test failed');
  for (const [kind, hours] of Object.entries(SETTINGS.hours)) {
    const then = 10000;
    if (due_(kind, then, then + hours * HOUR - 1) || !due_(kind, then, then + hours * HOUR)) throw Error('Time test failed');
  }
  for (const [sender, want] of [['example-owner','github'],['example-app[bot]','github'],['someone','keep'],['','keep'],['example-owner-fan','keep']]) {
    if (github_('Example <notifications@github.com>', sender, 'example-owner') !== want) throw Error('GitHub author check failed');
  }
  if (github_('other@example.com','example-owner','example-owner')) throw Error('GitHub sender check failed');
  console.log('Passed ' + cases.length + ' classification, 4 age and 6 GitHub checks');
}
