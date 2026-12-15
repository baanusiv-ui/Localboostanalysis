import {build} from 'esbuild';
import {mkdirSync,copyFileSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const out='dist-owner-enrolment';mkdirSync(out,{recursive:true});
await build({entryPoints:['supabase-runtime/owner-enrolment.mjs'],outfile:out+'/app.js',bundle:true,platform:'browser',format:'iife',target:'es2022',minify:true,legalComments:'inline',sourcemap:false,logLevel:'error'});
for(const f of ['index.html','style.css'])copyFileSync('supabase-runtime/owner-enrolment/'+f,out+'/'+f);
const files=['index.html','style.css','app.js'];
const manifest=files.map(f=>({file:f,bytes:readFileSync(out+'/'+f).length,sha256:createHash('sha256').update(readFileSync(out+'/'+f)).digest('hex')}));
writeFileSync(out+'/manifest.json',JSON.stringify(manifest,null,2));
for(const m of manifest){if(m.bytes>1500000)throw Error('Bundle too large');}
if(/sb_secret_|SUPABASE_DATABASE_URL|service_role.*eyJ/.test(readFileSync(out+'/app.js','utf8')))throw Error('Unexpected server credential material');
console.log(JSON.stringify(manifest));
