import {build} from 'esbuild';
import {mkdirSync,copyFileSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const out='dist-owner-enrolment';mkdirSync(out,{recursive:true});
await build({entryPoints:['supabase-runtime/owner-enrolment.mjs'],outfile:out+'/app.js',bundle:true,platform:'browser',format:'iife',target:'es2022',minify:true,legalComments:'inline',sourcemap:false,logLevel:'error'});
for(const f of ['index.html','style.css'])copyFileSync('supabase-runtime/owner-enrolment/'+f,out+'/'+f);
if(!readFileSync(out+'/index.html','utf8').includes("connect-src 'self' https://dmazzhiyljwxwthkzsuv.supabase.co"))throw Error('CSP must permit same-origin configuration and exact Auth endpoint');
const files=['index.html','style.css','app.js'];
const manifest=files.map(f=>({file:f,bytes:readFileSync(out+'/'+f).length,sha256:createHash('sha256').update(readFileSync(out+'/'+f)).digest('hex')}));
writeFileSync(out+'/manifest.json',JSON.stringify(manifest,null,2));
for(const m of manifest){if(m.bytes>1500000)throw Error('Bundle too large');}
// The official SDK itself contains the literal prefix "sb_secret_". Reject complete credentials, not SDK validation strings.
const bundle=readFileSync(out+'/app.js','utf8');
if(/sb_secret_[A-Za-z0-9_-]{20,}|SUPABASE_DATABASE_URL|postgres(?:ql)?:\/\//.test(bundle))throw Error('Unexpected server credential material');
for(const match of bundle.matchAll(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g)){
 let claims;try{claims=JSON.parse(Buffer.from(match[0].split('.')[1],'base64url').toString('utf8'));}catch{continue;}
 if(claims?.role==='service_role')throw Error('Unexpected privileged JWT');
}
const key=process.env.OWNER_ENROLMENT_PUBLISHABLE_KEY;
if(key!==undefined){
 if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))throw Error('Only a Supabase publishable key is permitted');
 writeFileSync(out+'/config.json',JSON.stringify({publishableKey:key}));
}else if(process.env.OWNER_ENROLMENT_HOST_BUILD==='1')throw Error('Publishable key required for hosted build');
console.log(JSON.stringify(manifest));
