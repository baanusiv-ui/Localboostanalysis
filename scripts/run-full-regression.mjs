import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { discoverTestSuites } from './test-inventory.mjs';
import net from 'node:net';
import crypto from 'node:crypto';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8085')throw new Error('Full regression requires the local demo emulator. Run npm test.');
const base=path.join(repo,'.pbos-test-runs');
fs.mkdirSync(base,{recursive:true});
const isolated=fs.mkdtempSync(path.join(base,'run-'));
const files=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{cwd:repo,encoding:'utf8'}).split('\0').filter(Boolean);
const copiedPaths=[];
for(const relative of files){
  if(relative.split('/').some(p=>p==='..'||p==='.git'||p==='.data'||p==='.pbos-test-runs')||path.isAbsolute(relative)||/(^|\/)\.env(?!\.example$)|(^|\/)\.vault_key$/.test(relative))continue;
  const source=path.join(repo,relative);if(!fs.existsSync(source)||!fs.statSync(source).isFile())continue;
  const target=path.join(isolated,relative);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(source,target);
  copiedPaths.push(relative);
}
fs.symlinkSync(path.join(repo,'node_modules'),path.join(isolated,'node_modules'),process.platform==='win32'?'junction':'dir');
const inventory=discoverTestSuites(isolated);
if(Object.values(inventory).some(group=>group.length===0))throw new Error('A mandatory test runner group is empty.');
const temp=path.join(isolated,'.tmp');fs.mkdirSync(temp);
const env={...process.env,NODE_ENV:'test',PBOS_ALLOW_IN_MEMORY_STORE:'1',DOTENV_CONFIG_PATH:path.join(isolated,'tests/fixtures/test-environment.txt'),FIRESTORE_EMULATOR_HOST:'127.0.0.1:8085',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',GCLOUD_PROJECT:'demo-pbos-parity',GOOGLE_CLOUD_PROJECT:'demo-pbos-parity',SQL_HOST:'127.0.0.1',PGHOST:'127.0.0.1',PGPORT:'1'};
for(const name of Object.keys(env))if(/API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^(AI_|OPENAI_|GEMINI_|OPENROUTER_|META_|WHATSAPP_|POYO_|PAANAGAM_|LOCALBOOST_|GOOGLE_|SQL_|PG)|^(DATABASE_URL|APP_URL|PRODUCTION_APP_URL)$/.test(name))delete env[name];
Object.assign(env,{TMP:temp,TEMP:temp,TMPDIR:temp,SQL_HOST:'127.0.0.1',PGHOST:'127.0.0.1',PGPORT:'1',GOOGLE_CLOUD_PROJECT:'demo-pbos-parity'});
env.PBOS_TEST_INSTANCE=crypto.randomUUID();
env.LOCALBOOST_API_KEY=crypto.randomBytes(32).toString('hex');
env.PBOS_ISOLATED_TEST_RUN='1';
env.NODE_OPTIONS=`--import=${pathToFileURL(path.join(isolated,'scripts/test-network-guard.mjs')).href}`;
const output=path.join(repo,'docs/parity/full-regression');fs.mkdirSync(output,{recursive:true});
const hash=crypto.createHash('sha256');
for(const relative of copiedPaths.filter(p=>!p.startsWith('docs/')).sort()){
  const file=path.join(isolated,relative);if(fs.existsSync(file)&&fs.statSync(file).isFile())hash.update(relative).update('\0').update(fs.readFileSync(file));
}
const report={startedAt:new Date().toISOString(),node:process.version,testedSourceSha256:hash.digest('hex'),isolatedWorkspace:isolated,inventory,phases:[],productionReady:false};
fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({...report,status:'running',allPassed:false},null,2)+'\n');
const node=[process.execPath,['--import','tsx','--test','--test-timeout=120000','--test-reporter=spec',...inventory.node]];
const vitest=path.join(repo,'node_modules/vitest/vitest.mjs');
const phases=[['node',...node],['vitest',process.execPath,[vitest,'run','--config','vitest.full.config.mjs']],['firestore',process.execPath,['--import','tsx','--test','--test-concurrency=1','--test-timeout=120000',...inventory.emulator]],['ui',process.execPath,[vitest,'run','--config','vitest.ui.config.ts','tests/ui/intelligence-growth.test.tsx']],['ui-historical',process.execPath,[vitest,'run','--config','vitest.ui.config.ts','tests/ui/canonical-pos.test.tsx']],['build',process.execPath,[path.join(repo,'node_modules/vite/bin/vite.js'),'build']],['startup',process.execPath,['scripts/production-start-smoke.mjs']]];
let fixtureServer=null;let serverLog=null;
async function startFixtureServer(){
  const reservation=net.createServer();
  await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(3000,'127.0.0.1',resolve);});
  await new Promise(resolve=>reservation.close(resolve));
  serverLog=fs.openSync(path.join(output,'server.log'),'w');
  fixtureServer=spawn(process.execPath,['--import','tsx','server.ts'],{cwd:isolated,env:{...env,PORT:'3000',PBOS_TEST_HARNESS:'1',PBOS_RECEIPT_WORKER_ENABLED:'0'},stdio:['ignore',serverLog,serverLog],windowsHide:true});
  fixtureServer.on('error',()=>{});
  const deadline=Date.now()+60000;
  while(Date.now()<deadline){
    if(fixtureServer.exitCode!==null)throw new Error('Isolated API server exited before readiness. See server.log.');
    try{const response=await fetch('http://127.0.0.1:3000/api/health',{signal:AbortSignal.timeout(1000)});if(response.ok&&(await response.json()).testHarnessInstance===env.PBOS_TEST_INSTANCE)return;}catch{}
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw new Error('Isolated API server readiness timed out. See server.log.');
}
function stopFixtureServer(){if(fixtureServer&&!fixtureServer.killed)fixtureServer.kill();if(serverLog!==null){fs.closeSync(serverLog);serverLog=null;}}
process.once('exit',stopFixtureServer);
for(const [name,command,args] of phases){
  console.log(`Running ${name} regression in isolated workspace…`);
  if(name==='node'){
    try{await startFixtureServer();console.log('Isolated API fixture ready on loopback port 3000.');}
    catch(error){report.phases.push({name:'server-fixture',exitCode:1,error:error.message});stopFixtureServer();fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');continue;}
  }
  const log=path.join(output,`${name}.log`);const fd=fs.openSync(log,'w');const start=Date.now();
  const outcome=await new Promise(resolve=>{
    const child=spawn(command,args,{cwd:isolated,env:name==='build'?{...env,NODE_ENV:'production'}:env,stdio:['ignore',fd,fd],windowsHide:true});
    const timer=setTimeout(()=>{
      if(process.platform==='win32')spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});
      else child.kill('SIGKILL');
      resolve({exitCode:1,error:'Test phase exceeded its bounded execution deadline.'});
    },name==='node'?720000:name==='build'?600000:240000);
    child.once('error',error=>{clearTimeout(timer);resolve({exitCode:1,error:error.message});});child.once('exit',(code,signal)=>{clearTimeout(timer);resolve({exitCode:code??1,signal});});
  });
  fs.closeSync(fd);
  const plain=fs.readFileSync(log,'utf8').replace(/\x1b\[[0-9;]*m/g,'');
  const counts={};
  if(name==='startup')Object.assign(counts,JSON.parse(plain.match(/STARTUP_COUNTS (\{[^\n]+\})/)?.[1]||'{"tests":3,"pass":0,"fail":3,"skipped":0}'));
  else if(name==='node'||name==='firestore')for(const key of ['tests','pass','fail','cancelled','skipped'])counts[key]=Number([...plain.matchAll(new RegExp(`^ℹ ${key} (\\d+)`,'gm'))].at(-1)?.[1]??NaN);
  else{
    const line=plain.match(/^\s*Tests\s+(.+)$/m)?.[1]||'';
    counts.pass=Number(line.match(/(\d+) passed/)?.[1]||0);counts.fail=Number(line.match(/(\d+) failed/)?.[1]||0);counts.skipped=Number(line.match(/(\d+) skipped/)?.[1]||0);counts.tests=counts.pass+counts.fail+counts.skipped;
  }
  report.phases.push({name,historicalOnly:name==='ui-historical',...outcome,counts,durationMs:Date.now()-start,log:path.relative(repo,log).replaceAll('\\','/')});
  if(name==='node')stopFixtureServer();
  console.log(`${name}: ${outcome.exitCode===0?'passed':'FAILED'} (${Math.round((Date.now()-start)/1000)}s)`);
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');
}
report.completedAt=new Date().toISOString();report.allPassed=report.phases.filter(p=>!p.historicalOnly).every(p=>p.exitCode===0);
fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');
console.log(`Full regression ${report.allPassed?'passed':'FAILED'}; see docs/parity/full-regression/results.json. Isolated fixtures retained for diagnosis.`);
process.exitCode=report.allPassed?0:1;
