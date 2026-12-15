// Read-only acceptance. No login, recovery email, cookies, token exchange or database writes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const origin='https://paanagam-owner-enrolment.onrender.com';
const auth='https://dmazzhiyljwxwthkzsuv.supabase.co';
const get=async path=>{
 const r=await fetch(origin+path,{redirect:'error',signal:AbortSignal.timeout(20000),cache:'no-store'});
 assert.equal(r.status,200,'Expected HTTPS 200 for '+path);
 return r;
};
const page=await get('/');
const html=await page.text();
assert.ok(html.includes('Paanagam owner authentication'));
assert.ok(html.includes('Content-Security-Policy')&&html.includes('no-referrer')&&html.includes('noindex,nofollow'));
assert.ok(html.includes('id="recover"')&&html.includes('id="mfa"')&&!html.includes('Sign in with Google'));
const cfg=await (await get('/config.json')).json();
assert.deepEqual(Object.keys(cfg),['publishableKey']);
assert.match(cfg.publishableKey,/^sb_publishable_[A-Za-z0-9_-]+$/);
const manifest=await (await get('/manifest.json')).json();
assert.equal(manifest.length,3);
for(const entry of manifest){
 assert.ok(['index.html','style.css','app.js'].includes(entry.file));
 const bytes=Buffer.from(await (await get('/'+entry.file)).arrayBuffer());
 assert.equal(bytes.length,entry.bytes);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256);
}
console.log('HTTPS, page content, publishable configuration and all 3 asset digests: PASS');
const h=page.headers;
console.log(JSON.stringify({cspHeader:!!h.get('content-security-policy'),frameProtection:/frame-ancestors\s+'none'/.test(h.get('content-security-policy')??'')||h.get('x-frame-options')?.toUpperCase()==='DENY',noStore:/no-store/.test(h.get('cache-control')??''),noSniff:h.get('x-content-type-options')==='nosniff',referrerPolicy:h.get('referrer-policy')==='no-referrer'}));
const settings=await fetch(auth+'/auth/v1/settings',{headers:{apikey:cfg.publishableKey},redirect:'error',signal:AbortSignal.timeout(20000)});
assert.equal(settings.status,200,'Public auth settings unavailable');
const x=await settings.json();
console.log(JSON.stringify({disableSignup:x.disable_signup??null,emailEnabled:x.external?.email??null,googleEnabled:x.external?.google??null,phoneEnabled:x.external?.phone??null,anonymousEnabled:x.external?.anonymous_users??null}));
console.log('No account credentials used; MFA and redirect acceptance require owner action.');
