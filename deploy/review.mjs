// Only public, reviewed text and the same normalized packages used by install() belong here.
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export const notes={
  'v1.1.2': [
    'Archive reports the Pacific date of a daily notice scan. Mail decisions and Spam deletion are unchanged.'
  ],
  'v1.1.3': [
    '**Permanent deletion** now covers a personalized Paramount+ scam. The normalized sender name and misspelled subject must match exactly, including the account name. The script rechecks previously skipped Spam once and keeps existing timers.',
    'Colgate data download notices with the ten-minute expiry text qualify for archiving after 24 hours.',
    'With Routine notices enabled, selected Facebook close-friend activity and two-day subscription reminders qualify after seven days. A one-time inbox search covers older matches for all three additions. Routine notices skip replies and forwards.'
  ]
};

// Compare the actual payloads, excluding unrelated files, worktree edits and formatting
// discarded by package_(). No live script content is available in discovery.
function packageDiff(packages){
  const dir=mkdtempSync(join(tmpdir(),'mail-review-'));
  try {
    for(const {folder,before,after} of packages){
      for(const [side,files] of [['a',before],['b',after]]){
        const dest=join(dir,side,folder);
        mkdirSync(dest,{recursive:true});
        writeFileSync(join(dest,'Code.gs'),files[0].source);
        writeFileSync(join(dest,'appsscript.json'),files[1].source);
      }
    }
    const result=spawnSync('git',['diff','--no-index','--no-prefix','--no-color',
      '--no-ext-diff','--no-textconv','--no-renames','--','a','b'],{cwd:dir,encoding:'utf8'});
    if(result.error||![0,1].includes(result.status)) throw Error('Cannot compare mail packages');
    return result.stdout;
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}

export function review({repo,prev,next,workflow,ci,packages,rehearsal,previousVerified}){
  const details=notes[next.tag];
  if(!details||!packages.every(p=>p.before[1].source===p.after[1].source))
    throw Error('Missing reviewed notes or changed permissions');
  const base='https://github.com/'+repo;
  const release=r=>'['+r.tag+' notes]('+base+'/releases/tag/'+r.tag+')';
  const commit=sha=>'[`'+sha+'`]('+base+'/commit/'+sha+')';
  const diff=packageDiff(packages);
  const width=(diff.match(/`+/g)||[]).reduce((max,s)=>Math.max(max,s.length+1),3);
  const fence='`'.repeat(width);
  const rows=packages.map(({folder,before,after})=>{
    const change=before[0].source===after[0].source?'Unchanged':'Update from '+prev.tag;
    const scope=JSON.parse(after[1].source).oauthScopes[0];
    return '| '+folder+' | '+change+' | Unchanged | `'+scope+'` |';
  });
  const summary=[
    '## '+(rehearsal?'Rehearsal only':'Review production deployment')+' · '+prev.tag+' → '+next.tag,
    '',
    rehearsal?'**No approval or deployment.** The proposed release is a pinned candidate. Publication, tag and Source checks for it are still pending.':
      'Review these changes before approving **production**. This compares release files. Live Google projects are checked after approval.',
    '',
    '### Release notes and mail behavior',
    '',
    ...details.map(line=>'- '+line),
    '- Spam deletion bypasses Trash. The default wait is seven unchanged days. With `FIRST_SCAN` enabled, an eligible match can be deleted on the next scan. Spam label, protected labels, single-message thread, attachment and version checks still apply.',
    '',
    '### Permissions and expected writes',
    '',
    '| Project | Code.gs | appsscript.json | Existing Gmail scope |',
    '| --- | --- | --- | --- |',...rows,'',
    'Both manifests and handlers passed validation. No new permissions. Only Spam retains full Gmail access. The standalone updater, triggers and private settings are outside the deployment.',
    '',
    '### Evidence',
    '',
    '- Previous · '+release(prev)+' · '+commit(prev.sha)+(previousVerified?' · `mail/verified` passed':' · initial baseline'),
    '- Proposed · '+(rehearsal?next.tag:release(next))+' · '+commit(next.sha),
    '- [Compare commits]('+base+'/compare/'+prev.sha+'...'+next.sha+') · [Offline tests passed on the proposed commit]('+base+'/actions/runs/'+ci+')',
    '- Workflow on main · '+commit(workflow),
    '- Checked public repository and owner, stable publication by the owner, lightweight tag and pinned source for '+(rehearsal?prev.tag+' only.':'both releases. Release ID and version increased.'),
    '',
    '### What happens after approval',
    '',
    '1. Recheck the current release, ordered pins, CI, updater pause and recent scheduled runs. Stop on unexpected live files or active executions.',
    '2. Recheck each changed project, write its complete package and verify read-back. Already matching projects are skipped.',
    '3. Wait for fresh time-driven completions of `archiveExpired` and `cleanSpam`. Recheck both packages and the release before recording `mail/verified`. Process completion alone cannot confirm mailbox outcomes.',
    '',
    '<details><summary>Exact production diff · normalized Apps Script files</summary>','',
    fence+'diff',diff?diff.replace(/\n$/,''):'No changes',fence,'','</details>',''
  ].join('\n');
  if(Buffer.byteLength(summary)>1024*1024) throw Error('Review exceeds the step summary limit');
  return summary;
}
