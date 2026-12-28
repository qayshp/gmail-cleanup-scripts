import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = path => readFileSync(new URL('../' + path, import.meta.url),'utf8');
const files = folder => [
  {name:'appsscript',type:'JSON',source:read(folder+'/appsscript.json')},
  {name:'Code',type:'SERVER_JS',source:read(folder+'/Code.gs')}
];
const settings = {
  REPOSITORY:'demo/test', REPOSITORY_ID:'12', OWNER_ID:'34', BASELINE_SHA:'a'.repeat(40),
  ARCHIVE_SCRIPT_ID:'archive'.repeat(8),
  SPAM_SCRIPT_ID:'spam'.repeat(12)
};
function boot(request) {
  const kv = {...settings};
  const props = {
    getProperties: ()=>({...kv}),
    getProperty: k=>kv[k]??null,
    setProperty(k,v) {kv[k]=v;},
    deleteProperty(k) {delete kv[k];},
    setProperties(v) {Object.assign(kv,v);}
  };
  const ctx=vm.createContext({
    ScriptApp:{getScriptId:()=> 'controller'.repeat(6),getOAuthToken:()=> 'test-only'},
    Utilities:{
      computeDigest:(_,s)=>createHash('sha256').update(s).digest(),
      DigestAlgorithm:{SHA_256:'SHA_256'},Charset:{UTF_8:'utf-8'},
      base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url'),
      base64Decode:s=>Buffer.from(s,'base64'),
      newBlob:b=>({getDataAsString:()=>b.toString('utf8')})
    },
    PropertiesService:{getScriptProperties:()=>props},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
    UrlFetchApp:{fetch(url,opts) {
      const data = request(url,opts);
      return {getResponseCode:()=>data.status||200,getContentText:()=>data.raw??JSON.stringify(data.value),
        getAllHeaders:()=>data.headers||{}};
    }}
  });
  vm.runInContext(read('sync/Code.gs')+'\nthis.targets=TARGETS;',ctx);
  return {ctx,kv};
}

test('both destinations enforce exact allowed manifests and file inventories',()=>{
  const {ctx}=boot();
  for (const t of ctx.targets) {
    const pair=files(t.folder);
    assert.equal(ctx.package_(pair,t).length,2);
    assert.throws(()=>ctx.package_([...pair,{name:'Custom'}],t));
    assert.throws(()=>ctx.package_(files(t.folder==='archive'?'spam':'archive'),t));
    const manifest=JSON.parse(pair[0].source);
    manifest.oauthScopes.push('https://www.googleapis.com/auth/script.external_request');
    pair[0].source=JSON.stringify(manifest);
    assert.throws(()=>ctx.package_(pair,t));
  }
});

test('private settings and Google authorization stay out of every public request',()=>{
  const seen=[];
  const {ctx,kv}=boot((url,opts)=>{
    seen.push({url,opts});
    if(url.startsWith('https://api.github.com/')) return {value:{}};
    return {value:{scriptId:settings.ARCHIVE_SCRIPT_ID,files:files('archive')}};
  });
  ctx.publicJSON_('/releases/latest');
  ctx.content_(ctx.targets[0]);
  assert.equal(seen.length,2);
  const [pub,priv]=seen;
  for(const endpoint of seen) assert.equal(endpoint.opts.followRedirects,false);
  assert.match(pub.url,/^https:\/\/api\.github\.com\/repos\//);
  assert.equal(pub.opts.headers.Authorization,undefined);
  for(const v of [kv.ARCHIVE_SCRIPT_ID,kv.SPAM_SCRIPT_ID]) assert.ok(!JSON.stringify(pub).includes(v));
  assert.equal(priv.url,'https://script.googleapis.com/v1/projects/'+settings.ARCHIVE_SCRIPT_ID+'/content');
  assert.equal(priv.opts.headers.Authorization,'Bearer test-only');
  kv.ARCHIVE_SCRIPT_ID='not-a-path/../../';
  assert.throws(()=>ctx.content_(ctx.targets[0]));
  assert.equal(seen.length,2);
});

test('HTTP errors do not disclose headers, destination IDs or response bodies',()=>{
  const {ctx}=boot(()=>({status:403,value:{private:'sensitive error text'}}));
  assert.throws(()=>ctx.content_(ctx.targets[0]),/^Error: Google archive HTTP 403$/);
});

function sandbox() {
  const latest = 'b'.repeat(40);
  const local={archive:files('archive'),spam:files('spam')};
  const writes=[];
  const release = {id:1,tag_name:'v1.0.0',author:{id:34},published_at:'2026-01-01',draft:false,
    prerelease:false,body:'Source: '+latest};
  const {ctx,kv}=boot((url,opts)=>{
    if(url==='https://github.com/demo/test/releases/latest'){
      assert.equal(opts.headers.Authorization,undefined);
      assert.equal(opts.followRedirects,false);
      return {status:302,headers:{Location:'https://github.com/demo/test/releases/tag/'+release.tag_name}};
    }
    if(url.startsWith('https://api.github.com/repos/demo/test')){
      assert.equal(opts.headers.Authorization,undefined);
      const path = url.substring('https://api.github.com/repos/demo/test'.length);
      if(!path) return {value:{id:12,owner:{id:34},full_name:'demo/test',private:false}};
      if(path==='/releases/latest') return {value:release};
      if(path.startsWith('/git/ref/tags/')) return {value:{ref:'refs/tags/'+release.tag_name,object:{type:'commit',sha:latest}}};
      throw Error('Unexpected path');
    }
    if(url.startsWith('https://raw.githubusercontent.com/')){
      assert.equal(opts.headers.Authorization,undefined);
      assert.equal(opts.followRedirects,false);
      const prefix='https://raw.githubusercontent.com/demo/test/'+latest+'/';
      assert.ok(url.startsWith(prefix));
      const file=url.slice(prefix.length);
      assert.match(file,/^(archive|spam)\/(Code\.gs|appsscript\.json)$/);
      return {raw:read(file)+(file.endsWith('gs')?'\n// Release update\n':'')};
    }
    const folder = url.includes(settings.ARCHIVE_SCRIPT_ID)?'archive':'spam';
    const scriptId = folder==='archive'?settings.ARCHIVE_SCRIPT_ID:settings.SPAM_SCRIPT_ID;
    assert.equal(url,'https://script.googleapis.com/v1/projects/'+scriptId+'/content');
    if(opts.method==='put'){
      writes.push(folder);
      local[folder]=JSON.parse(opts.payload).files;
    }
    return {value:{files:local[folder],scriptId}};
  });
  kv.BASELINE_SHA=latest;
  kv.MIGRATION_HASHES=JSON.stringify(Object.fromEntries(
    ctx.targets.map(t=>[t.folder,ctx.digest_(ctx.package_(local[t.folder],t))])
  ));
  return {ctx,kv,local,writes,release};
}

test('preview reads without changing projects and a successful sync is idempotent',()=>{
  const {ctx,kv,writes,local}=sandbox();
  ctx.previewSync();
  assert.deepEqual(writes,[]);
  assert.equal(kv.INSTALLED,undefined);
  ctx.syncRelease();
  assert.deepEqual(writes,['archive','spam']);
  assert.equal(kv.MIGRATION_HASHES,undefined);
  for (const project of Object.values(local)) assert.ok(project.find(f=>f.name==='Code').source.endsWith('// Release update\n'));
  ctx.syncRelease();
  assert.equal(writes.length,2);
});
test('drift in either project stops both updates',()=>{
  for (const folder of ['spam','archive']) {
    const {ctx,local,writes}=sandbox();
    local[folder][1].source+='\n// Unexpected live edit';
    assert.throws(()=>ctx.syncRelease(),/live edits detected/);
    assert.deepEqual(writes,[]);
  }
});
test('foreign authors, prereleases, drafts and repointed tags cannot trigger deployment',()=>{
  for(const update of [{author:{id:99}},{prerelease:true},{draft:true},{body:'Source: '+ 'c'.repeat(40)}]){
    const {ctx,release,writes}=sandbox();
    Object.assign(release,update);
    assert.throws(()=>ctx.syncRelease());
    assert.deepEqual(writes,[]);
  }
});

test('first deployment requires the reviewed commit and explicit migration hashes for live differences',()=>{
  for (const change of [kv=>delete kv.MIGRATION_HASHES, kv=>kv.BASELINE_SHA='d'.repeat(40)]) {
    const {ctx,kv,writes}=sandbox();
    change(kv);
    assert.throws(()=>ctx.syncRelease());
    assert.deepEqual(writes,[]);
  }
});

test('a partial update retries only the unfinished project',()=>{
  const {ctx,kv,writes}=sandbox();
  const fetch=ctx.UrlFetchApp.fetch;
  ctx.UrlFetchApp.fetch=(url,opts)=>{
    if(url.includes(kv.SPAM_SCRIPT_ID) && opts.method==='put') throw Error('temporary failure');
    return fetch(url,opts);
  };
  assert.throws(()=>ctx.syncRelease(),/Google spam connection failed/);
  assert.deepEqual(writes,['archive']);
  assert.equal(kv.INSTALLED,undefined);
  ctx.UrlFetchApp.fetch=fetch;
  ctx.syncRelease();
  assert.deepEqual(writes,['archive','spam']);
  assert.equal(JSON.parse(kv.INSTALLED).tag,'v1.0.0');
});

test('subsequent deployments check both the release number and the semantic version',()=>{
  const {ctx,release,writes}=sandbox();
  ctx.syncRelease();
  release.id++;
  release.tag_name='v0.9.9';
  assert.throws(()=>ctx.syncRelease(),/increasing/);
  release.tag_name='v1.0.1';
  release.id--;
  assert.throws(()=>ctx.syncRelease(),/replay/);
  release.id++;
  ctx.syncRelease();
  assert.deepEqual(writes,['archive','spam']);
});

test('idle polling uses one public call while previews revalidate both targets',()=>{
  const {ctx}=sandbox();
  ctx.syncRelease();
  const seen=[],fetch=ctx.UrlFetchApp.fetch;
  ctx.UrlFetchApp.fetch=(url,opts)=>{seen.push(url);return fetch(url,opts)};
  ctx.syncRelease({triggerUid:'example'});
  assert.deepEqual(seen,['https://github.com/demo/test/releases/latest']);
  ctx.previewSync();
  assert.equal(seen.filter(u=>u.startsWith('https://script.googleapis.com/')).length,2);
});

test('the public latest link can skip work but never authorize or redirect a deployment',()=>{
  const {ctx,release,writes}=sandbox();
  ctx.syncRelease();
  const fetch=ctx.UrlFetchApp.fetch;
  release.author.id=99;
  const requests=[];
  ctx.UrlFetchApp.fetch=(url,opts)=>{
    requests.push(url);
    if(url==='https://github.com/demo/test/releases/latest'){
      return {getResponseCode:()=>302,getAllHeaders:()=>({location:'https://example.invalid/tag/v1.0.0'})};
    }
    return fetch(url,opts);
  };
  assert.throws(()=>ctx.syncRelease(),/account owner/);
  assert.deepEqual(requests,['https://github.com/demo/test/releases/latest','https://api.github.com/repos/demo/test/releases/latest']);
  assert.deepEqual(writes,['archive','spam']);
});

test('rate limits defer scheduled runs without writes and repeated failures are reported',()=>{
  const {ctx,kv,writes}=sandbox();
  const fetch=ctx.UrlFetchApp.fetch;
  const event={triggerUid:'example'};
  ctx.UrlFetchApp.fetch=()=>({getResponseCode:()=>403,getAllHeaders:()=>({'x-ratelimit-remaining':'0'})});
  assert.throws(()=>ctx.previewSync(),/rate limit/);
  ctx.syncRelease(event);
  ctx.syncRelease(event);
  assert.equal(kv.THROTTLED,'2');
  assert.throws(()=>ctx.syncRelease(event),/rate limit/);
  assert.deepEqual(writes,[]);
  ctx.UrlFetchApp.fetch=fetch;
  ctx.syncRelease(event);
  assert.equal(kv.THROTTLED,undefined);
  assert.deepEqual(writes,['archive','spam']);
});
