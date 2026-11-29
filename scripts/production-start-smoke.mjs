import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8085'||process.env.PBOS_ISOLATED_TEST_RUN!=='1'||path.basename(path.dirname(process.cwd()))!=='.pbos-test-runs')throw new Error('Production smoke is restricted to an isolated local emulator workspace.');
const start=JSON.parse(fs.readFileSync('package.json','utf8')).scripts.start;
if(!['node server.ts','node --import tsx server.ts'].includes(start))throw new Error('Update the smoke runner for the configured production entrypoint.');
const reservation=net.createServer();await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve);});
const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
const logPath=path.resolve('.tmp/production-server.log');fs.mkdirSync(path.dirname(logPath),{recursive:true});const fd=fs.openSync(logPath,'w');
const child=spawn(process.execPath,start.split(' ').slice(1),{cwd:process.cwd(),env:{...process.env,NODE_ENV:'production',PORT:String(port),PBOS_ALLOW_IN_MEMORY_STORE:'0',PBOS_RECEIPT_WORKER_ENABLED:'0'},stdio:['ignore',fd,fd],windowsHide:true});
let passed=0;
try{
  const deadline=Date.now()+45000;let ready=false;
  while(Date.now()<deadline){
    if(child.exitCode!==null)throw new Error(`Production entrypoint exited (${child.exitCode}). ${fs.readFileSync(logPath,'utf8').slice(-2200)}`);
    try{if(fs.readFileSync(logPath,'utf8').includes(`listening on port ${port}`)){const res=await fetch(`http://127.0.0.1:${port}/api/health`,{signal:AbortSignal.timeout(1000)});const data=await res.json();if(res.ok&&data.service==='paanagam-intelligence-api'&&data.standaloneProductionMode===true){ready=true;break;}}}catch{}
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  if(!ready)throw new Error('Production startup did not become healthy within its deadline.');
  passed++;console.log('PASS production backend starts using the configured npm start entrypoint');
  const index=await fetch(`http://127.0.0.1:${port}/`);if(!index.ok||!(await index.text()).includes('Paanagam'))throw new Error('Production build is not served with official branding.');
  passed++;console.log('PASS production server serves the built Paanagam frontend');
  const finance=await fetch(`http://127.0.0.1:${port}/api/v1/pbos/finance/ledger`);if(finance.status!==401)throw new Error(`Production financial endpoint returned ${finance.status} without authentication.`);await finance.text();
  passed++;console.log('PASS production financial API rejects unauthenticated callers');
}catch(error){console.error(error.message);process.exitCode=1;}
finally{if(!child.killed)child.kill();fs.closeSync(fd);console.log(`STARTUP_COUNTS ${JSON.stringify({tests:3,pass:passed,fail:3-passed,skipped:0})}`);}
