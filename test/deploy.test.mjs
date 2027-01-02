import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {repo,owner,plan,main,install,completed,validate} from '../deploy/release.mjs';

const read=(sha,path)=>execFileSync('git',['show',sha+':'+path],{encoding:'utf8'});
function files(sha,{folder}){
  return [{name:'Code',type:'SERVER_JS',source:read(sha,folder+'/Code.gs')},
    {name:'appsscript',type:'JSON',source:read(sha,folder+'/appsscript.json')}];
}
const info={full_name:repo,owner:{id:owner},id:1514464066,private:false};
function release(i){
  return {id:i+1,tag_name:plan[i][0],author:{id:owner},draft:false,prerelease:false,
    published_at:'2026-01-01',body:'Source: '+plan[i][1]};
}
const ref=i=>({ref:'refs/tags/'+plan[i][0],object:{type:'commit',sha:plan[i][1]}});
const ciRun=i=>({head_sha:plan[i][1],head_repository:info,conclusion:'success',status:'completed',
  event:'push',path:'.github/workflows/test.yml',id:12345});
test('release gate rejects a fork, foreign author, unpinned source, draft and moved tag',()=>{
  assert.equal(validate(info,release(1),ref(1)).sha,plan[1][1]);
  for(const change of [{author:{id:1}},{body:''},{draft:true},{prerelease:true}]){
    assert.throws(()=>validate(info,{...release(1),...change},ref(1)));
  }
  assert.throws(()=>validate({...info,id:2},release(1),ref(1)));
  assert.throws(()=>validate(info,release(1),ref(2)));
});

test('both projects preflight before writing, recheck drift and verify read-back',async()=>{
  for(const failure of ['spam','manifest','race','readback']){
    let reads=0,writes=0;
    const api={guard:async()=>{},write:async()=>writes++,read:async t=>{
      const data=files(plan[0][1],t);
      reads++;
      if(failure===t.folder||failure==='race'&&reads===3) data[0].source+='\n// local';
      if(failure==='manifest') data[1].source='{}';
      return data;
    }};
    await assert.rejects(install(plan[0][1],plan[1][1],api,true));
    assert.equal(writes,failure==='readback'?1:0);
  }
});
test('editor runs and stale successes cannot verify a scheduled deployment',()=>{
  const p={functionName:'cleanSpam',processType:'TIME_DRIVEN',startTime:new Date(1000).toISOString(),processStatus:'COMPLETED'};
  assert.equal(completed([p],'cleanSpam',999),true);
  assert.equal(completed([p],'cleanSpam',1000),false);
  assert.equal(completed([{...p,processType:'EDITOR'}],'cleanSpam',0),false);
  assert.throws(()=>completed([{...p,processStatus:'FAILED'}],'cleanSpam',0));
});

test('simulated GitHub, OAuth, Google reads, writes, retries and status recording across pinned releases',async t=>{
  const ids=['a'.repeat(40),'s'.repeat(40)];
  const env={GITHUB_REF:'refs/heads/main',GITHUB_SHA:'d'.repeat(40),GITHUB_REPOSITORY:repo,
    GH_TOKEN:'fake-github',ARCHIVE_SCRIPT_ID:ids[0],SPAM_SCRIPT_ID:ids[1],UPDATER_PAUSED:'no'};
  Object.assign(process.env,env);
  const local=['archive','spam'].map(folder=>files(plan[0][1],{folder}));
  const writes=[],passed=new Set();
  let index=0,after=false;
  const reply=value=>new Response(JSON.stringify(value));
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(opts.redirect,'error');
    const u=new URL(url);
    if(u.hostname==='api.github.com'){
      assert.equal(opts.headers.Authorization,'Bearer fake-github');
      const path=u.pathname.slice(('/repos/'+repo).length);
      if(!path) return reply(info);
      if(path==='/git/ref/heads/main') return reply({object:{sha:env.GITHUB_SHA}});
      if(path==='/releases/latest') return reply(release(index));
      if(path.startsWith('/releases/tags/')) return reply(release(index-1));
      if(path.startsWith('/git/ref/tags/')) return reply(ref(plan.findIndex(([tag])=>path.endsWith('/'+tag))));
      if(path.startsWith('/commits/')) return reply({statuses:passed.has(path.split('/')[2])?[{context:'mail/verified',state:'success'}]:[]});
      if(path.startsWith('/actions/')) return reply({workflow_runs:[ciRun(index)]});
      if(path.startsWith('/statuses/')) {passed.add(path.split('/')[2]);return reply({});}
      throw Error('unexpected GitHub call');
    }
    if(u.hostname==='oauth2.googleapis.com') return reply({access_token:'fake-google',expires_in:3600});
    assert.equal(u.hostname,'script.googleapis.com');
    assert.equal(opts.headers.Authorization,'Bearer fake-google');
    const n=ids.findIndex(id=>url.includes(id));
    assert.ok(n>=0);
    if(u.pathname.includes('processes')) return reply({processes:[{functionName:['archiveExpired','cleanSpam'][n],
      startTime:new Date(Date.now()+(after?5000:-5000)).toISOString(),processType:'TIME_DRIVEN',processStatus:'COMPLETED'}]});
    if(opts.method==='PUT'){local[n]=JSON.parse(opts.body).files;writes.push(n);}
    return reply({scriptId:ids[n],files:local[n]});
  });
  process.env.EXPECTED_TAG=plan[0][0];
  await main('preview');
  await assert.rejects(main('deploy'));
  for(index of [1,2]){
    process.env.EXPECTED_TAG=plan[index][0];
    after=false;
    process.env.UPDATER_PAUSED='no';
    await assert.rejects(main('deploy'));
    process.env.UPDATER_PAUSED='yes';
    await main('preview');
    assert.deepEqual(writes,[]);
    await main('deploy',async()=>{after=true;});
    assert.deepEqual(writes.splice(0),index===1?[0]:[0,1]);
    await main('record');
    assert.ok(passed.has(plan[index][1]));
    await main('deploy',async()=>{after=true;});
    assert.deepEqual(writes,[]);
  }
});

function discovery(t){
  const dir=mkdtempSync(join(tmpdir(),'mail-discovery-'));
  const env={...process.env};
  const summary=join(dir,'summary'),output=join(dir,'output');
  const state={index:2,passed:[1],ci:ciRun(2),extra:{}};
  const settings={REQUEST:'auto',GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:repo,
    GITHUB_SHA:'d'.repeat(40),GITHUB_STEP_SUMMARY:summary,GITHUB_OUTPUT:output,
    GH_TOKEN:'synthetic-token',ARCHIVE_SCRIPT_ID:'synthetic-id',GOOGLE_REFRESH_TOKEN:'private-test'};
  Object.assign(process.env,settings);
  t.after(()=>{
    for(const key of Object.keys(settings)){
      if(key in env) process.env[key]=env[key];
      else delete process.env[key];
    }
    rmSync(dir,{recursive:true,force:true});
  });
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(new URL(url).origin,'https://api.github.com');
    assert.equal(opts.method,undefined);
    const path=url.slice(('https://api.github.com/repos/'+repo).length);
    const reply=data=>new Response(JSON.stringify(data));
    if(!path) return reply(info);
    if(path==='/git/ref/heads/main') return reply({object:{sha:process.env.GITHUB_SHA}});
    if(path==='/releases/latest'){
      const r=release(state.index);
      return reply({...r,body:r.body+'\n\n![remote](https://untrusted.example/image)\nprivate-test',...state.extra});
    }
    if(path==='/releases/tags/'+plan[state.index-1][0]) return reply(release(state.index-1));
    for(const [i,[tag,sha]] of plan.entries()){
      if(path==='/git/ref/tags/'+tag) return reply(ref(i));
      if(path==='/commits/'+sha+'/status') return reply({statuses:state.passed.includes(i)?[{context:'mail/verified',state:'success'}]:[]});
    }
    if(path==='/actions/workflows/test.yml/runs?event=push&head_sha='+plan[2][1])
      return reply({workflow_runs:[state.ci]});
    throw Error('Unexpected discovery request');
  });
  return {summary,output,state};
}

test('scheduled v1.1.3 discovery shows both exact public package diffs before approval',async t=>{
  const {summary,output}=discovery(t);
  await main('discover');
  const report=readFileSync(summary,'utf8');
  assert.equal(readFileSync(output,'utf8'),'run=true\ntag=v1.1.3\n');
  const before=plan[1][1],after=plan[2][1];
  for(const expected of ['Review production deployment','v1.1.2 → v1.1.3','/releases/tag/v1.1.2',
    '/releases/tag/v1.1.3','/compare/'+before+'...'+after,'/actions/runs/12345','/commit/'+process.env.GITHUB_SHA,
    'mail/verified','lightweight tag','No new permissions','gmail.modify','https://mail.google.com/',
    'Permanent deletion','Paramount+','FIRST_SCAN','seven unchanged days','Colgate','Routine notices',
    'one-time inbox search','read-back','archiveExpired','cleanSpam']){
    assert.ok(report.includes(expected),expected);
  }
  assert.doesNotMatch(report,/private-test|synthetic-|untrusted\.example|sync\/Code|test\/cleanup|Rehearsal/);
  const diff=execFileSync('git',['diff','--no-color','--no-ext-diff','--no-textconv',
    '--src-prefix=a/','--dst-prefix=b/',before,after,'--','archive','spam'],{encoding:'utf8'});
  assert.ok(diff.includes('a/archive/Code.gs')&&diff.includes('a/spam/Code.gs'));
  assert.equal(report.split('```diff\n')[1].split('```')[0],diff);
});

test('main rehearses the pinned follow-up with no job outputs or publication claims',async t=>{
  const {summary,output,state}=discovery(t);
  state.index=1;
  process.env.REQUEST='check';
  await main('discover');
  const report=readFileSync(summary,'utf8');
  assert.match(report,/Rehearsal only · v1.1.2 → v1.1.3/);
  assert.match(report,/Publication, tag and Source checks for it are still pending/);
  assert.ok(report.includes(plan[2][1])&&report.includes('a/spam/Code.gs'));
  assert.doesNotMatch(report,/\/releases\/tag\/v1.1.3|Review production deployment/);
  assert.ok(!existsSync(output));
});

test('wrong CI, release drift, missing verification or unwritable summary cannot request approval',async t=>{
  const {state,output,summary}=discovery(t);
  for(const invalid of [{head_sha:plan[1][1]},{head_repository:{id:3}},{event:'pull_request'},
    {path:'other.yml'},{status:'in_progress'},{conclusion:'failure'},{id:'bad'}]){
    state.ci={...ciRun(2),...invalid};
    await assert.rejects(main('discover'));
  }
  state.ci=ciRun(2);
  state.extra={body:'Source: '+plan[1][1]};
  await assert.rejects(main('discover'));
  state.extra={};
  state.passed=[];
  await assert.rejects(main('discover'));
  state.passed=[1];
  delete process.env.GITHUB_STEP_SUMMARY;
  await assert.rejects(main('discover'));
  assert.ok(!existsSync(output)&&!existsSync(summary));
});

test('a verified scheduled release does not request another approval or render another diff',async t=>{
  const {summary,output,state}=discovery(t);
  state.passed=[1,2];
  await main('discover');
  assert.equal(readFileSync(output,'utf8'),'run=false\ntag=v1.1.3\n');
  assert.ok(!existsSync(summary));
});
