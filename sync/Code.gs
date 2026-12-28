// Standalone private project. Uses the Apps Script API, never the Gmail API.
// Only the two mail projects may be updated. This updater never replaces itself.
const TARGETS = [
  {folder:'archive', key:'ARCHIVE_SCRIPT_ID', handler:'archiveExpired', scope:'https://www.googleapis.com/auth/gmail.modify'},
  {folder:'spam', key:'SPAM_SCRIPT_ID', handler:'cleanSpam', scope:'https://mail.google.com/'}
];

function normalize_(source) {
  return source.replace(/\r\n?/g, '\n').trimEnd() + '\n';
}

function canonical_(x) {
  if (Array.isArray(x)) return x.map(canonical_);
  if (x && typeof x === 'object') {
    return Object.fromEntries(Object.keys(x).sort().map(k => [k,canonical_(x[k])]));
  }
  return x;
}

function package_(files, t) {
  if (!Array.isArray(files) || files.length !== 2) throw Error(t.folder + ': expected exactly two files');
  const code = files.find(f => f.name === 'Code' && f.type === 'SERVER_JS');
  const manifest = files.find(f => f.name === 'appsscript' && f.type === 'JSON');
  if (!code || !manifest || !code.source || !manifest.source) throw Error(t.folder + ': missing files');
  const expected = {
    timeZone:'America/Los_Angeles', runtimeVersion:'V8', exceptionLogging:'STACKDRIVER',
    dependencies:{enabledAdvancedServices:[{userSymbol:'Gmail',serviceId:'gmail',version:'v1'}]},
    oauthScopes:[t.scope]
  };
  let parsed;
  try { parsed = JSON.parse(manifest.source); }
  catch (error) { throw Error(t.folder + ': malformed manifest'); }
  if (JSON.stringify(canonical_(parsed)) !== JSON.stringify(canonical_(expected))) {
    throw Error(t.folder + ': unexpected manifest or permissions');
  }
  const source = normalize_(code.source);
  if (!source.includes('function ' + t.handler + '(') || !source.includes('function preview(')) {
    throw Error(t.folder + ': missing handler');
  }
  return [
    {name:'Code',type:'SERVER_JS',source:source},
    {name:'appsscript',type:'JSON',source:JSON.stringify(expected, null, 2)}
  ];
}

function digest_(files) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(files), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes);
}

// Install in a third private Google project. Never pair this script with Gmail scopes.
// Account configuration is in Script Properties. No OAuth or GitHub keys are stored.
function previewSync() { sync_(false); }
function syncRelease(event) {
  // Let the next hourly trigger retry transient throttling. Surface persistent failures.
  const props = PropertiesService.getScriptProperties();
  const scheduled = !!(event && event.triggerUid);
  const count = Number(props.getProperty('THROTTLED') || 0);
  try {
    sync_(true);
    if (scheduled && count) props.deleteProperty('THROTTLED');
  } catch (error) {
    if (!scheduled || error.message !== 'GitHub rate limit' || count >= 2) throw error;
    props.setProperty('THROTTLED',String(count + 1));
    console.warn('GitHub rate limit. No mail project changed. Retry next hour.');
  }
}

// Optional, read-only migration aid for a pair of reviewed private originals.
// Never adopt a live edit automatically. See docs/deployment.md before using.
function inspectBaseline() {
  config_();
  const hashes = {};
  for (const t of TARGETS) hashes[t.folder] = digest_(content_(t));
  console.log(JSON.stringify(hashes));
}

function config_() {
  const p = PropertiesService.getScriptProperties().getProperties();
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(p.REPOSITORY || '') ||
      !/^[1-9][0-9]*$/.test(p.REPOSITORY_ID || '') || !/^[1-9][0-9]*$/.test(p.OWNER_ID || '') ||
      !/^[\da-f]{40}$/.test(p.BASELINE_SHA || '') ||
      !TARGETS.every(t => /^[\w-]{30,150}$/.test(p[t.key] || '') && p[t.key] !== ScriptApp.getScriptId()) ||
      p.ARCHIVE_SCRIPT_ID === p.SPAM_SCRIPT_ID) throw Error('Check private project settings');
  return p;
}

// The public latest-release link can only tell us to skip work. Never follow
// its redirect or use it to select a commit. An update requires the API below.
function sameLatestTag_(p, installed) {
  const base = 'https://github.com/' + p.REPOSITORY + '/releases/';
  try {
    const r = UrlFetchApp.fetch(base + 'latest', {
      followRedirects:false, muteHttpExceptions:true, headers:{'User-Agent':'mail-script-release-sync'}
    });
    const h = r.getAllHeaders();
    const location = h[Object.keys(h).find(k => k.toLowerCase() === 'location')];
    return r.getResponseCode() === 302 && location === base + 'tag/' + installed.tag;
  } catch (error) { return false; }
}

function release_(p) {
  const r = publicJSON_('/releases/latest');
  if (r.draft !== false || r.prerelease !== false || !r.published_at ||
      String(r.author.id) !== p.OWNER_ID || !Number.isSafeInteger(r.id) ||
      !/^v(?:0|[1-9]\d{0,7})\.(?:0|[1-9]\d{0,7})\.(?:0|[1-9]\d{0,7})$/.test(r.tag_name)) {
    throw Error('Only stable releases published by the account owner qualify');
  }
  const tag = r.tag_name;
  const pins = String(r.body || '').split(/\r?\n/).filter(l => /^Source:/.test(l));
  const info = publicJSON_('');
  if (String(info.id) !== p.REPOSITORY_ID || info.full_name !== p.REPOSITORY ||
      String(info.owner.id) !== p.OWNER_ID || info.private !== false) throw Error('Unexpected repository');
  const ref = publicJSON_('/git/ref/tags/' + tag);
  if (ref.ref !== 'refs/tags/' + tag || ref.object.type !== 'commit' ||
      !/^[0-9a-f]{40}$/.test(ref.object.sha)) throw Error('Expected a lightweight tag pointing to a commit');
  const sha = ref.object.sha;
  if (!(r.immutable === true && pins.length === 0) &&
      (pins.length !== 1 || pins[0] !== 'Source: ' + sha)) throw Error('Release source pin does not match tag');
  return {id:r.id, tag, sha};
}

function newer_(next, current) {
  if (!current) return true;
  if (next.id === current.id && next.tag === current.tag && next.sha === current.sha) return false;
  if (next.id <= current.id) throw Error('Release replay or change');
  const a = next.tag.slice(1).split('.').map(Number);
  const b = current.tag.slice(1).split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) {
    if (a[i] < b[i]) break;
    return true;
  }
  throw Error('Only increasing stable versions qualify');
}

function source_(t, sha) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw Error('Invalid commit');
  const files = [['Code','SERVER_JS','.gs'],['appsscript','JSON','.json']].map(([name,type,ext]) => {
    const path = t.folder + '/' + name + ext;
    const url = 'https://raw.githubusercontent.com/' + config_().REPOSITORY + '/' + sha + '/' + path;
    const source = fetchText_(url,{headers:{'User-Agent':'mail-script-release-sync'}},'GitHub');
    if (!source || source.length > 250000) throw Error('Unexpected release file');
    return {name,type,source};
  });
  return package_(files,t);
}

// Use different hosts and headers for public reads and private project updates.
// Do not log HTTP bodies, identifiers, headers, script source, or account details.
function publicJSON_(path) {
  if (path !== '' && !/^\/[A-Za-z0-9._?=/-]*$/.test(path) || path.includes('..')) throw Error('Invalid public path');
  return fetchJson_('https://api.github.com/repos/' + config_().REPOSITORY + path,
    {headers:{Accept:'application/vnd.github+json','User-Agent':'mail-script-release-sync'}}, 'GitHub');
}

function fetchText_(url, options, service) {
  let response;
  try {
    response = UrlFetchApp.fetch(url, Object.assign({followRedirects:false, muteHttpExceptions:true}, options));
  } catch (error) { throw Error(service + ' connection failed'); }
  const status = response.getResponseCode();
  if (service === 'GitHub' && (status === 403 || status === 429)) {
    const headers = response.getAllHeaders();
    const limited = Object.keys(headers).some(k =>
      (k.toLowerCase() === 'x-ratelimit-remaining' && String(headers[k]) === '0') ||
      k.toLowerCase() === 'retry-after');
    if (limited || status === 429) throw Error('GitHub rate limit');
  }
  if (status !== 200) throw Error(service + ' HTTP ' + status);
  return response.getContentText('UTF-8');
}

function fetchJson_(url, options, service) {
  const text = fetchText_(url, options, service);
  try { return JSON.parse(text); }
  catch (error) { throw Error(service + ' returned invalid JSON'); }
}

function content_(t, files) {
  const project = config_()[t.key];
  if (!/^[\w-]{30,150}$/.test(project) || project === ScriptApp.getScriptId()) throw Error('Invalid destination');
  const options = {headers:{Authorization:'Bearer ' + ScriptApp.getOAuthToken()}};
  if (files) {
    options.method = 'put';
    options.contentType = 'application/json';
    options.payload = JSON.stringify({files:files});
  }
  const url = 'https://script.googleapis.com/v1/projects/' + project + '/content';
  const response = fetchJson_(url, options, 'Google ' + t.folder);
  if (response.scriptId !== project) throw Error('Unexpected project in response');
  return package_(response.files,t);
}

function sync_(live) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const config = config_();
    let state, migration;
    try {
      state = config.INSTALLED ? JSON.parse(config.INSTALLED) : null;
      migration = !state && config.MIGRATION_HASHES ? JSON.parse(config.MIGRATION_HASHES) : null;
    } catch (error) { throw Error('Invalid saved configuration'); }
    if (config.INSTALLED && (!state || !state.hashes || !state.tag || !Number.isSafeInteger(state.id))) {
      throw Error('Invalid installation record');
    }
    if (live && state && sameLatestTag_(config,state)) {
      console.log('Already installed ' + state.tag);
      return;
    }
    const release = release_(config);
    if (!state && release.sha !== config.BASELINE_SHA) throw Error('First release must match BASELINE_SHA');
    const next = {id:release.id, tag:release.tag, sha:release.sha, hashes:{}};
    const changed = newer_(release,state);
    if (live && !changed) {
      console.log('Already installed ' + release.tag);
      return;
    }
    // Read the entire input and both installed projects before the first write.
    const plan = TARGETS.map(t => {
      const pkg = source_(t,release.sha);
      const desired = digest_(pkg);
      next.hashes[t.folder] = desired;
      const baseline = state ? state.hashes[t.folder] : migration ? migration[t.folder] : desired;
      const actual = digest_(content_(t));
      if (actual !== baseline && actual !== desired) throw Error(t.folder + ': live edits detected');
      return {t,pkg,desired,actual};
    });
    const writes = plan.filter(item => item.desired !== item.actual);
    console.log(JSON.stringify({live,version:release.tag,commit:release.sha,changes:writes.map(item=>item.t.folder)}));
    if (!live) return;
    for (const {t,pkg,actual,desired} of writes) {
      if (digest_(content_(t)) !== actual) throw Error(t.folder + ': edits during preflight');
      content_(t,pkg);
      if (digest_(content_(t)) !== desired) throw Error(t.folder + ': read-back failed');
    }
    const properties = PropertiesService.getScriptProperties();
    properties.setProperty('INSTALLED',JSON.stringify(next));
    if (migration) properties.deleteProperty('MIGRATION_HASHES');
    console.log('Verified ' + release.tag);
  } finally {
    lock.releaseLock();
  }
}
