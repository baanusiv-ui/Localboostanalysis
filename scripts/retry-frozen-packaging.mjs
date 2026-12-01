// Resume only packaging checks on the exact isolated workspace whose functional suites passed.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import crypto from 'node:crypto';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(repo,'docs/parity/full-regression');const reportPath=path.join(output,'results.json');
if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8085')throw new Error('Only the local demo emulator is permitted.');
const report=JSON.parse(fs.readFileSync(reportPath,'utf8'));const isolated=path.resolve(report.isolatedWorkspace);
if(path.dirname(isolated)!==path.join(repo,'.pbos-test-runs')||!fs.existsSync(path.join(isolated,'scripts/production-start-smoke.mjs')))throw new Error('Untrusted frozen workspace.');
for(const name of ['node','vitest','firestore','ui'])if(report.phases.find(p=>p.name===name)?.exitCode!==0)throw new Error(`Cannot resume packaging: ${name} did not pass.`);
if(!report.phases.find(p=>p.name==='build')?.error?.includes('bounded execution deadline'))throw new Error('Resume is restricted to a recorded packaging timeout.');
report.packagingRetryHistory=[...(report.packagingRetryHistory||[]),{recordedAt:new Date().toISOString(),reason:'Frozen functional suites passed; build exceeded initial 240-second budget. Retry packaging without replacing the tested source.',phases:report.phases.filter(p=>['build','startup'].includes(p.name))}];
report.phases=report.phases.filter(p=>!['build','startup'].includes(p.name));report.allPassed=false;report.status='retrying frozen packaging';fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');
const env={...process.env};for(const name of Object.keys(env))if(/API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^(AI_|OPENAI_|GEMINI_|OPENROUTER_|META_|WHATSAPP_|POYO_|PAANAGAM_|LOCALBOOST_|GOOGLE_|SQL_|PG)|^(DATABASE_URL|APP_URL|PRODUCTION_APP_URL)$/.test(name))delete env[name];
Object.assign(env,{NODE_ENV:'test',PBOS_ALLOW_IN_MEMORY_STORE:'0',PBOS_RECEIPT_WORKER_ENABLED:'0',PBOS_ISOLATED_TEST_RUN:'1',PBOS_TEST_INSTANCE:crypto.randomUUID(),LOCALBOOST_API_KEY:crypto.randomBytes(32).toString('hex'),DOTENV_CONFIG_PATH:path.join(isolated,'tests/fixtures/test-environment.txt'),FIRESTORE_EMULATOR_HOST:'127.0.0.1:8085',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',GCLOUD_PROJECT:'demo-pbos-parity',GOOGLE_CLOUD_PROJECT:'demo-pbos-parity',PGHOST:'127.0.0.1',PGPORT:'1',TMP:path.join(isolated,'.tmp'),TEMP:path.join(isolated,'.tmp'),TMPDIR:path.join(isolated,'.tmp'),NODE_OPTIONS:`--import=${pathToFileURL(path.join(isolated,'scripts/test-network-guard.mjs')).href}`});
for(const name of ['build','startup']){
 const fd=fs.openSync(path.join(output,`${name}.log`),'w');const start=Date.now();
 const args=name==='build'?[path.join(repo,'node_modules/vite/bin/vite.js'),'build']:['scripts/production-start-smoke.mjs'];
 const outcome=await new Promise(resolve=>{const child=spawn(process.execPath,args,{cwd:isolated,env:name==='build'?{...env,NODE_ENV:'production'}:env,stdio:['ignore',fd,fd],windowsHide:true});const timer=setTimeout(()=>{if(process.platform==='win32')spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});else child.kill('SIGKILL');resolve({exitCode:1,error:'Packaging retry exceeded bounded deadline.'});},name==='build'?600000:120000);child.once('error',e=>{clearTimeout(timer);resolve({exitCode:1,error:e.message});});child.once('exit',(code,signal)=>{clearTimeout(timer);resolve({exitCode:code??1,signal});});});
 fs.closeSync(fd);const plain=fs.readFileSync(path.join(output,`${name}.log`),'utf8');const counts=name==='startup'?JSON.parse(plain.match(/STARTUP_COUNTS (\{[^\n]+\})/)?.[1]||'{"tests":3,"pass":0,"fail":3,"skipped":0}'):{tests:0,pass:0,fail:0,skipped:0};
 report.phases.push({name,...outcome,counts,durationMs:Date.now()-start,log:`docs/parity/full-regression/${name}.log`,frozenSourcePackagingRetry:true});console.log(`${name}: ${outcome.exitCode===0?'passed':'FAILED'}`);fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');
}
report.completedAt=new Date().toISOString();report.status='complete';report.allPassed=report.phases.every(p=>p.exitCode===0);fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');process.exitCode=report.allPassed?0:1;
