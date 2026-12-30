import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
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
      if(path.startsWith('/actions/')) return reply({workflow_runs:[{head_sha:plan[index][1],head_repository:info,conclusion:'success'}]});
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
