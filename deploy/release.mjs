// Only reviewed main code executes. Neither tag contents nor remote scripts run here.
import {readFileSync, appendFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {review} from './review.mjs';

export const repo='qayshp/gmail-cleanup-scripts';
export const owner=714080;
export const plan=[
  ['v1.1.1','60d238dc26b0455234ba12fa24b19c6405781d75'],
  ['v1.1.2','eb5571449b4a23ea921cb9bbecc4163b46ee3a2e'],
  ['v1.1.3','5cdae3c6ba4ec3a013c303f86abaafda16e19f42']
];
const env=process.env;
const context='mail/verified';
const config={OWNER_ID:String(owner),REPOSITORY:repo,REPOSITORY_ID:'1514464066'};
function check(ok){if(!ok) throw Error('Check failed');}
const shared=readFileSync(new URL('../sync/Code.gs',import.meta.url),'utf8');
const {targets,pack,newer}=runInNewContext(shared+'\n({targets:TARGETS,pack:package_,newer:newer_})');

export function validate(info,r,ref){
  const api={'':info,'/releases/latest':r,['/git/ref/tags/'+r.tag_name]:ref};
  return runInNewContext(shared+'\npublicJSON_=read; release_(config)',{config,read:path=>api[path]});
}
function source(sha,t){
  const read=file=>execFileSync('git',['show',sha+':'+t.folder+'/'+file],{encoding:'utf8'});
  return pack([{name:'Code',type:'SERVER_JS',source:read('Code.gs')},
    {name:'appsscript',type:'JSON',source:read('appsscript.json')}],t);
}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function install(previous,next,api,live,load=source){
  const changes=[];
  for(const t of targets){
    const before=load(previous,t), desired=load(next,t), actual=pack(await api.read(t),t);
    check(equal(actual,before)||equal(actual,desired));
    if(!equal(actual,desired)) changes.push({t,actual,desired});
  }
  if(live){
    for(const {t,actual,desired} of changes){
      await api.guard();
      check(equal(pack(await api.read(t),t),actual));
      await api.write(t,desired);
      check(equal(pack(await api.read(t),t),desired));
    }
    for(const t of targets) check(equal(pack(await api.read(t),t),load(next,t)));
  }
  return changes.map(c=>c.t.folder);
}

export function completed(processes,handler,since){
  const runs=processes.filter(p=>p.functionName===handler&&p.processType==='TIME_DRIVEN'&&Date.parse(p.startTime)>since);
  check(runs.every(p=>['RUNNING','PAUSED','DELAYED','COMPLETED'].includes(p.processStatus)));
  return runs.length>0&&runs.every(p=>p.processStatus==='COMPLETED');
}

let stage='configuration';
async function json(url,opts={}){
  const res=await fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(30000)});
  check(res.ok);
  return res.json();
}
function github(path,body){
  check(env.GH_TOKEN);
  return json('https://api.github.com/repos/'+repo+path,{
    headers:{Authorization:'Bearer '+env.GH_TOKEN,'Content-Type':'application/json'},
    ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
}
async function release(){
  stage='GitHub release checks';
  const info=await github('');
  check((await github('/git/ref/heads/main')).object.sha===env.GITHUB_SHA);
  const get=async r=>{
    check(plan.some(([tag])=>tag===r.tag_name));
    return validate(info,r,await github('/git/ref/tags/'+r.tag_name));
  };
  const next=await get(await github('/releases/latest'));
  const index=plan.findIndex(([tag,sha])=>next.tag===tag&&next.sha===sha);
  check(index>=0);
  const prev=index?await get(await github('/releases/tags/'+plan[index-1][0])):next;
  check(prev.sha===plan[Math.max(index-1,0)][1]);
  if(index) check(newer(next,prev));
  return {prev,next,index};
}
async function passed(sha){
  const data=await github('/commits/'+sha+'/status');
  return data.statuses.some(s=>s.context===context&&s.state==='success');
}
async function exactCI(sha){
  const ci=await github('/actions/workflows/test.yml/runs?event=push&head_sha='+sha);
  const run=ci.workflow_runs.find(r=>r.head_sha===sha&&r.head_repository?.id===1514464066&&
    r.event==='push'&&r.status==='completed'&&r.conclusion==='success'&&
    r.path==='.github/workflows/test.yml'&&Number.isSafeInteger(r.id)&&r.id>0);
  check(run);
  return run.id;
}
async function deploymentChecks({prev,next,index}){
  stage='ordered release and CI checks';
  check(index>0);
  if(index>1) check(await passed(prev.sha));
  for(const [,sha] of plan.slice(index+1)) check(!await passed(sha));
  return exactCI(next.sha);
}
async function summarize(pair,rehearsal=false){
  const ci=await deploymentChecks(pair);
  stage='public deployment review';
  const {prev,next,index}=pair;
  const packages=targets.map(t=>({folder:t.folder,before:source(prev.sha,t),after:source(next.sha,t)}));
  const summary=review({repo,prev,next,workflow:env.GITHUB_SHA,ci,packages,rehearsal,previousVerified:index>1});
  appendFileSync(env.GITHUB_STEP_SUMMARY,summary);
  console.log(rehearsal?'Rehearsed':'Prepared review for',prev.tag,'to',next.tag,'with CI',ci);
}
function google(){
  const ids=targets.map(t=>env[t.key]);
  check(ids.every(id=>/^[\w-]{30,150}$/.test(id||''))&&ids[0]!==ids[1]);
  let token,expires=0;
  async function call(t,processes=false,files){
    if(Date.now()>=expires){
      stage='Google authorization';
      const body=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,
        refresh_token:env.GOOGLE_REFRESH_TOKEN,grant_type:'refresh_token'});
      const auth=await json('https://oauth2.googleapis.com/token',{method:'POST',body});
      check(auth.access_token&&auth.expires_in>120);
      token=auth.access_token;
      expires=Date.now()+(auth.expires_in-90)*1000;
    }
    stage=processes?'scheduled execution check':files?'project update':'project content verification';
    const id=env[t.key];
    const path=processes?'processes:listScriptProcesses?scriptId='+id+'&pageSize=50':'projects/'+id+'/content';
    const result=await json('https://script.googleapis.com/v1/'+path,{
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      ...(files?{method:'PUT',body:JSON.stringify({files})}:{})});
    if(processes) return result.processes||[];
    check(result.scriptId===id);
    return result.files;
  }
  return {read:t=>call(t),write:(t,files)=>call(t,false,files),runs:t=>call(t,true)};
}
export async function main(mode,wait=sleep){
  check(env.GITHUB_REPOSITORY===repo&&env.GITHUB_REF==='refs/heads/main');
  const pair=await release();
  const {next,prev,index}=pair;
  const expected=next.tag;
  if(mode==='discover'){
    console.log('Verified stable release',expected,next.sha);
    if(env.REQUEST==='check'){
      // Exercise the next pinned candidate on main without publishing any job outputs.
      const candidate=plan[index+1];
      if(candidate&&(!index||await passed(next.sha))){
        const [tag,sha]=candidate;
        await summarize({prev:next,next:{tag,sha},index:index+1},true);
      }
      return;
    }
    const preview=env.REQUEST==='preview';
    const run=preview||!!(index&&(env.REQUEST==='deploy'||!await passed(next.sha)));
    if(run&&!preview) await summarize(pair);
    appendFileSync(env.GITHUB_OUTPUT,'run='+run+'\ntag='+expected+'\n');
    return;
  }
  check(expected===env.EXPECTED_TAG);
  if(mode==='record'){
    await github('/statuses/'+next.sha,{state:'success',context,description:'Installed files and scheduled processes verified'});
    return;
  }
  check(['deploy','preview'].includes(mode));
  const live=mode==='deploy';
  if(live){
    check(index>0&&env.UPDATER_PAUSED==='yes');
    await deploymentChecks(pair);
  }
  const api=google();
  api.guard=async()=>check(equal((await release()).next,next));
  for(const t of targets){
    const runs=await api.runs(t);
    const latest=runs.filter(p=>p.functionName===t.handler&&p.processType==='TIME_DRIVEN')
      .sort((a,b)=>Date.parse(b.startTime)-Date.parse(a.startTime))[0];
    check(latest?.processStatus==='COMPLETED'&&Date.parse(latest.startTime)>Date.now()-3*3600000);
    check(!runs.some(p=>['RUNNING','PAUSED','DELAYED'].includes(p.processStatus)));
  }
  const changes=await install(prev.sha,next.sha,api,live);
  console.log(expected,live?'Read-back passed':'Preview only',changes.join(',')||'no changes');
  if(!live) return;
  const since=Date.now();
  for(let i=0;i<85;i++){
    await wait(60000);
    const ok=await Promise.all(targets.map(async t=>completed(await api.runs(t),t.handler,since)));
    if(ok.every(Boolean)){
      await api.guard();
      check(!(await install(next.sha,next.sha,api,false)).length);
      console.log('Verified both filesets and completed hourly handlers for '+expected);
      return;
    }
  }
  throw Error('Timeout');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main(process.argv[2]).catch(()=>{console.error('Stopped during '+stage+'. Check both projects before retrying.');process.exitCode=1;});
}
