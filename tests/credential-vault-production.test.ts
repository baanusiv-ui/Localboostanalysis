import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const moduleUrl=pathToFileURL(path.resolve('src/lib/crypto.ts')).href;
function probe(code:string,secret?:string){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'pbos-vault-'));
 const env={...process.env,NODE_ENV:'production',CREDENTIAL_ENCRYPTION_KEY:'',CREDENTIAL_VAULT_SECRET:secret||''};
 try {
  const result=spawnSync(process.execPath,['--import',pathToFileURL(path.resolve('node_modules/tsx/dist/loader.mjs')).href,'--input-type=module','-e',`import {encryptCredential,decryptCredential} from ${JSON.stringify(moduleUrl)};${code}`],{cwd:directory,env,encoding:'utf8',timeout:15000});
  assert.equal(fs.existsSync(path.join(directory,'.vault_key')),false,'production must never create a local fallback key');
  assert.equal(result.status,0,result.stderr);
  return result.stdout.trim();
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
}
test('production credential encryption fails closed without a configured durable key',()=>{
 assert.equal(probe(`try{encryptCredential({token:'fixture'});process.exit(2)}catch(e){if(!e.message.includes('CREDENTIAL_VAULT_SECRET_REQUIRED'))throw e;console.log('denied')}`),'denied');
});
test('production credential decryption also refuses an unconfigured key',()=>{
 assert.equal(probe(`try{decryptCredential('','','');process.exit(2)}catch(e){if(!e.message.includes('CREDENTIAL_VAULT_SECRET_REQUIRED'))throw e;console.log('denied')}`),'denied');
});
test('a configured production key recovers credentials across independent process restarts',()=>{
 const secret='controlled-test-secret-never-used-in-production';
 const encrypted=probe(`console.log(JSON.stringify(encryptCredential({token:'fixture'})))`,secret);
 assert.equal(probe(`const r=${encrypted};console.log(decryptCredential(r.encryptedPayload,r.iv,r.authTag).token)`,secret),'fixture');
});
