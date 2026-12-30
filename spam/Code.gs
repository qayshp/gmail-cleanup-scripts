/** Gmail Spam Cleanup. Schedule only cleanSpam, hourly.
 * Seven unchanged days by default. SPAM_MODE=FIRST_SCAN removes that wait.
 * No messages are sent, relabeled, marked read, moved, or trashed.
 * The only mailbox write is a permanent, individual deletion.
 */
// Keep personal configuration in Apps Script Project Settings > Script properties.
function ownerEmail_() {
  const owner = (PropertiesService.getScriptProperties().getProperty('OWNER_EMAIL') || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(owner)) throw Error('Set OWNER_EMAIL to the primary mailbox address');
  return owner;
}

function ownerName_() {
  const local = ownerEmail_().split('@')[0].normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!local) throw Error('OWNER_EMAIL must contain an alphanumeric local part');
  return local;
}

const WEEK = 7 * 24 * 60 * 60 * 1000;
const PREFIX = 'spam7.';
// Re-evaluate old negative results once. Existing observation records stay intact.
const SKIP = 'skip:2';

function preview() { scan_(false); }
function cleanSpam() { scan_(true); }

function decode_(text) {
  // Gmail may leave MIME encoded words in sender names or subjects.
  try {
    return text.replace(/\?=\s+(?==\?)/g, '?=').replace(/=\?utf-8\?([bq])\?([^?]+)\?=/gi, (all, mode, data) => {
      if (mode.toLowerCase() === 'b') return Utilities.newBlob(Utilities.base64Decode(data)).getDataAsString('UTF-8');
      return decodeURIComponent(data.replace(/_/g,' ').replace(/%/g,'%25').replace(/=([\da-f]{2})/gi,'%$1'));
    }).normalize('NFKC').toLowerCase().trim();
  } catch (e) { return ''; }
}

function header_(part, key) {
  const h = (part.headers || []).filter(x => x.name.toLowerCase() === key);
  return h.length === 1 ? h[0].value || '' : '';
}

function campaign_(from, subject) {
  const m = decode_(from).match(/^([^<>@]+)<[^<>@\s]+@([a-z0-9.-]+\.[a-z]{2,})>$/);
  if (!m || /(^|\.)(norton\.com|nortonlifelock\.com|gen\.digital|samsclub\.com|walmart\.com|paramountplus\.com|paramount\.com|endurancewarranty\.com|endurance\.com|google\.com|gmail\.com|apple\.com|icloud\.com|microsoft\.com|dropbox\.com)$/.test(m[2])) return '';
  const name = m[1].replace(/[^a-z0-9]/g, '');
  const s = decode_(subject).replace(/[’']/g, '').replace(/[^a-z0-9]+/g,' ').trim();
  if (/^(re|fw|fwd) /.test(s)) return '';
  if (name === 'nortonsecurityalert' && /^your norton account has been suspended(?: \d{2} \d{2} \d{4})?$/.test(s)) return 'norton';
  if (name === 'samsclub' && s.includes('your sams club plus membership has expired renew for just 9 99 today')) return 'sams';
  if (name === 'paramount' && s.includes('membership has expiired youur accouunt paramount will be removed today')) return 'paramount';
  if (name === 'paramount' && s === 'hi ' + ownerName_() + ' youur accouunt paramount will be removed today') return 'paramount';
  if (name === 'enduranceauto' && /urgent lock in your \d{4} endurance pricing 300 off ends soon/.test(s)) return 'endurance';
  if (name === 'paymentdeclined' && /we have to suspend your account today|your cloud account has been locked|final notice your files will be deleted today/.test(s)) return 'payment';
  if (/(blocked|locked|suspended).*your photos and videos will be (deleted|removed)/.test(s) && name === ownerName_()) return 'photos';
  return '';
}

function candidate_(m) {
  const labels = m.labelIds || [];
  if (!m.id || !m.threadId || !m.payload || !m.historyId || !labels.includes('SPAM')) return '';
  if (!labels.every(x => /^(SPAM|UNREAD|CATEGORY_(PERSONAL|UPDATES|SOCIAL|PROMOTIONS|FORUMS))$/.test(x))) return '';
  return campaign_(header_(m.payload,'from'), header_(m.payload,'subject'));
}

function attached_(part) {
  if (!part || !part.mimeType || part.filename || (part.body && part.body.attachmentId)) return true;
  if ((part.headers || []).some(h => /^content-disposition$/i.test(h.name) && /attachment|filename\s*\*?=/i.test(h.value))) return true;
  if (/^multipart\//i.test(part.mimeType) && !(part.parts || []).length) return true;
  return (part.parts || []).some(attached_);
}

function same_(m, record) {
  return !!record && m.id === record.id && m.threadId === record.thread &&
    String(m.historyId) === record.version && !!record.rule && candidate_(m) === record.rule;
}

function due_(r, now) {
  return Number.isSafeInteger(r.since) && r.since > 0 && now - r.since >= WEEK;
}

// Only the production adapter below invokes the permanent Gmail API method.
function finish_(api, r, now, live, firstScan = false) {
  if ((!firstScan && !due_(r, now)) || !api.solo(r)) return false;
  const fresh = api.full(r.id);
  const received = Number(fresh.internalDate);
  if (!same_(fresh,r) || attached_(fresh.payload) || !Number.isSafeInteger(received) ||
      received <= 0 || received > now || (!firstScan && now - received < WEEK)) return false;
  if (live) api.erase(r.id);
  return true;
}

function gmail_() {
  const messages = Gmail.Users.Messages;
  if (typeof messages.remove !== 'function') throw Error('Permanent Gmail method unavailable');
  return {
    meta: id => messages.get('me', id, {format:'metadata', metadataHeaders:['From','Subject'],
      fields:'id,threadId,labelIds,historyId,internalDate,payload/headers'}),
    solo: r => {
      const thread = Gmail.Users.Threads.get('me', r.thread, {format:'minimal', fields:'messages/id'});
      return !!thread.messages && thread.messages.length === 1 && thread.messages[0].id === r.id;
    },
    full: id => messages.get('me', id, {format:'full'}),
    // In Apps Script remove maps to Gmail users.messages.delete. Never retry a stale decision.
    erase: id => messages.remove('me', id)
  };
}

function scan_(live) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return;
  try {
    selfTest_();
    if (Gmail.Users.getProfile('me').emailAddress.toLowerCase() !== ownerEmail_()) throw Error('Unexpected account');
    const api = gmail_();
    const store = PropertiesService.getScriptProperties();
    const saved = store.getProperties();
    const mode = saved.SPAM_MODE || 'SEVEN_DAYS';
    if (mode !== 'FIRST_SCAN' && mode !== 'SEVEN_DAYS') throw Error('Unknown SPAM_MODE');
    const firstScan = mode === 'FIRST_SCAN';
    const ids = new Set();
    let token;
    do {
      const args = {includeSpamTrash:true, labelIds:['SPAM'], q:'in:spam -has:attachment -is:starred', maxResults:500};
      if (token) args.pageToken = token;
      const page = Gmail.Users.Messages.list('me', args);
      for (const x of page.messages || []) ids.add(x.id);
      token = page.nextPageToken;
    } while (token);
    // Forget timers when messages leave the eligible Spam list. Only opaque IDs, times and rule names persist.
    if (live) for (const key of Object.keys(saved)) {
      if (key.startsWith(PREFIX) && !ids.has(key.slice(PREFIX.length))) store.deleteProperty(key);
    }
    const stats = {live:live, mode:mode, listed:ids.size, matched:0, due:0, deleted:0};
    // Read pending matches every time. Cache immutable nonmatching sender and subject pairs by ID only.
    const order = Array.from(ids).sort((a,b) => Number(!!saved[PREFIX+a]) - Number(!!saved[PREFIX+b]));
    let cost = 0;
    for (const id of order) {
      const key = PREFIX + id;
      if (live && saved[key] === SKIP) continue;
      if (cost >= 4800) { Utilities.sleep(61000); cost = 0; }
      const m = api.meta(id);
      cost += 20;
      if (m.id !== id || !m.historyId || !m.threadId || !m.payload || !m.payload.headers) throw Error('Missing Gmail metadata');
      if (!live && !stats.probed) {
        // Read-only integration check of both final Gmail reads. Never call erase in preview.
        const sample = api.full(id);
        if (sample.id !== id || !sample.payload || !sample.payload.mimeType) throw Error('Message probe failed');
        stats.probed = api.solo({thread:m.threadId, id:id}) ? 'single' : 'multiple or missing';
        cost += 100;
      }
      const rule = candidate_(m);
      if (!rule) {
        if (live && !campaign_(header_(m.payload,'from'),header_(m.payload,'subject'))) store.setProperty(key,SKIP);
        else if (live && saved[key]) store.deleteProperty(key);
        continue;
      }
      stats.matched++;
      const now = Date.now();
      // Immediate mode still compares two independent reads of this same message.
      let record = {id:id,thread:m.threadId,version:String(m.historyId),rule:rule,since:now};
      if (!firstScan) {
        const prior = saved[key] && saved[key] !== 'skip' && saved[key] !== SKIP ? JSON.parse(saved[key]) : null;
        if (!same_(m,prior)) {
          if (live) store.setProperty(key, JSON.stringify(record));
          continue;
        }
        if (!due_(prior,now)) continue;
        record = prior;
      }
      cost += 130;
      if (finish_(api,record,now,live,firstScan)) {
        stats.due++;
        if (live) {
          stats.deleted++;
          if (saved[key]) store.deleteProperty(key);
          console.log('Deleted one matching Spam message, rule ' + rule);
        }
      } else if (live && saved[key]) store.deleteProperty(key);
    }
    console.log(JSON.stringify(stats));
  } finally {
    lock.releaseLock();
  }
}

function selfTest_() {
  let checks = 0;
  const check = ok => { if (!ok) throw Error('Stopped at safety check ' + (checks+1)); checks++; };
  const samples = [
    ['Norton Security ALERT','Your Norton Account Has Been Suspended 26-12-2026','norton'],
    ["Sam'sClub","Your Sam's Club Plus Membership has Expired - Renew for Just $9.99 Today!",'sams'],
    ['**Paramount+**','Membership Has Expiired ! Youur Accouunt Paramount+ Will-Be Removed Today','paramount'],
    ['Paramount+®','Hi ' + ownerName_() + ' , Youur Accouunt Paramount+ Will-Be Removed Today ✔️','paramount'],
    ['Endurance_Auto','Urgent: Lock In Your 2026 Endurance Pricing + $300 OFF — Ends Soon!','endurance'],
    ['𝗣aym𝗲nt_Declin𝗲d','Sorry, We Have To Suspend Your Account Today!','payment'],
    [ownerName_(),"We've blocked your account! Your photos and videos will be deleted on Friday",'photos']
  ];
  for (const [name,s,expected] of samples) {
    check(campaign_(name+' <test@unrelated.example>',s) === expected);
    check(!campaign_(name+'-other <test@unrelated.example>',s));
    check(!campaign_(name+' <test@unrelated.example>','Re: '+s));
  }
  check(!campaign_('Norton Security ALERT <x@news.norton.com>',samples[0][1]));
  check(!campaign_('Payment Declined <x@unrelated.example>','Your payment was declined'));
  const rec = {id:'mock', thread:'thread', rule:'norton', version:'10', since:1000};
  const message = {id:'mock',threadId:'thread',historyId:'10',internalDate:'500',labelIds:['SPAM','UNREAD'],
    payload:{mimeType:'text/html',headers:[{name:'From',value:'Norton Security ALERT <x@unrelated.example>'},{name:'Subject',value:samples[0][1]}]}};
  let current = message;
  const calls = [];
  const fake = {solo:()=>true, full:()=>current, erase:id=>calls.push(id)};
  const time = rec.since + WEEK;
  check(!finish_(fake,rec,time-1,true));
  check(finish_(fake,rec,rec.since,false,true));
  check(!finish_(fake,rec,rec.since-501,true,true));
  check(!finish_({...fake,solo:()=>false},rec,time,true,true));
  check(finish_(fake,rec,time,false));
  check(!finish_({...fake,solo:()=>false},rec,time,true));
  for (const labels of [['INBOX'],[],...['INBOX','TRASH','STARRED','IMPORTANT','SENT','DRAFT','Label_1'].map(l=>['SPAM',l])]) {
    current = {...message,labelIds:labels};
    check(!finish_(fake,rec,time,true));
    check(!finish_(fake,rec,time,true,true));
  }
  for (const diff of [{historyId:'11'},{id:'different'},{threadId:'different'},{internalDate:'2000'},
    {payload:{...message.payload,filename:'document.pdf'}},
    {payload:{...message.payload,parts:[{mimeType:'image/png',body:{attachmentId:'test'}}]}},
    {payload:{...message.payload,headers:[]}}]) {
    current = {...message,...diff};
    check(!finish_(fake,rec,time,true));
    check(!finish_(fake,rec,rec.since,true,true));
  }
  check(calls.length === 0);
  current = message;
  check(finish_(fake,rec,time,true) && calls.length === 1 && calls[0] === 'mock');
  check(finish_(fake,rec,rec.since,true,true) && calls.length === 2 && calls[1] === 'mock');
  console.log('Passed ' + checks + ' simulated checks');
}
