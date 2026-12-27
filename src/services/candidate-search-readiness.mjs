import {inspectLandingHtml} from './candidate-landing-evidence.mjs';
// Fixed public evidence only; not a robots implementation or an indexability verdict.
const origin='https://96degree.co.in';
export const searchAgents=['Googlebot','Bingbot','Applebot','OAI-SearchBot','PerplexityBot','GPTBot','Google-Extended','ClaudeBot'];
import {landingPaths,directives} from './landing-contract.mjs';
export {landingPaths};
export async function boundedText(response,maxBytes=256*1024){
 if(!response.body)throw Error('Missing body');
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let size=0,text='';
 try{
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>maxBytes)throw Error('Public payload exceeds bound');
   text+=decoder.decode(value,{stream:true});
  }
  return text+decoder.decode();
 }finally{try{await reader.cancel();}catch{}reader.releaseLock();}
}

// Report literal path evidence only. Unsupported patterns cannot establish access.
function pathRules(groups,path){
 const rules=groups.flatMap(g=>g.rules).filter(r=>r.value);
 if(!groups.length)return 'unknown';
 if(rules.some(r=>!r.value.startsWith('/')||/[*%$]/.test(r.value)))return 'unsupported';
 const hits=rules.filter(r=>path.startsWith(r.value));
 if(!hits.length)return 'unmatched';
 const longest=Math.max(...hits.map(r=>r.value.length));
 const keys=new Set(hits.filter(r=>r.value.length===longest).map(r=>r.key));
 return keys.size>1?'conflict':hits.find(r=>r.value.length===longest).key;
}
export function inspectRobots(text){
 const groups=[];
 let agents=[],rules=[];
 const flush=()=>{if(agents.length)groups.push({agents,rules});agents=[];rules=[];};
 for(const raw of text.split(/\r?\n/)){
  const line=raw.split('#')[0].trim();
  if(!line)continue;
  const match=/^([^:]+):\s*(.*)$/.exec(line);
  if(!match)continue;
  const key=match[1].trim().toLowerCase(),value=match[2].trim();
  if(key==='user-agent'){
   if(rules.length)flush();
   agents.push(value.toLowerCase());
  }else if(key==='allow'||key==='disallow'){
   if(agents.length)rules.push({key,value});
  }
 }
 flush();
 return searchAgents.map(agent=>{
  const matching=groups.filter(g=>g.agents.includes(agent.toLowerCase()));
  const directives=matching.flatMap(g=>g.rules);
  const scope=matching.length?matching:groups.filter(g=>g.agents.includes('*'));
  const policies=landingPaths.map(path=>pathRules(scope,path));
  return {agent,policies,namedGroup:matching.length>0,allowRoot:directives.some(r=>r.key==='allow'&&r.value==='/'),disallowRoot:directives.some(r=>r.key==='disallow'&&r.value==='/')};
 });
}
// Only recognize this site's simple urlset, not sitemap indexes or external URLs.
export function inspectSitemap(text){
 const cleaned=text.replace(/<!--[\s\S]*?-->/g,'').trim();
 if(/<!DOCTYPE|<!ENTITY|<!\[CDATA\[/i.test(cleaned)||!/^(?:<\?xml[^?]*\?>\s*)?<urlset(?:\s[^>]*)?>[\s\S]*<\/urlset>\s*$/.test(cleaned))throw Error('Unsupported sitemap');
 const urls=[...cleaned.matchAll(/<url(?:\s[^>]*)?>([\s\S]*?)<\/url>/g)];
 if(urls.length===0||urls.length>5000||urls.length!==(cleaned.match(/<url(?:\s[^>]*)?>/g)||[]).length||urls.length!==(cleaned.match(/<loc>/g)||[]).length)throw Error('Unsupported sitemap');
 const seen=new Set();
 for(const entry of urls){
  const loc=[...entry[1].matchAll(/<loc>\s*([^<>]+?)\s*<\/loc>/g)];
  if(loc.length!==1||loc[0][1].includes('&'))throw Error('Unsupported loc');
  const url=new URL(loc[0][1]);
  if(url.origin!==origin||url.username||url.password||url.hash||seen.has(url.href))throw Error('Invalid location');
  seen.add(url.href);
 }
 return {reportedUrls:seen.size,landing:landingPaths.map(path=>({path,listed:seen.has(origin+path)}))};
}
async function read(path,types,request,inspect){
 let status=null;
 try{
  const response=await request(origin+path,{method:'GET',redirect:'manual',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(8000)});
  status=response.status;
  const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if(status!==200||!types.includes(type)){await response.body?.cancel();return {status,evidence:null};}
  return {status,evidence:inspect?await inspect(response):null};
 }catch{return {status,evidence:null};}
}
// Once a crawler prefix starts, later comma-separated tokens may share its scope.
// Parameterized directives are not crawler names. Keep earlier general evidence.
export function generalHeaderTokens(header){
 if(header===null)return null;
 const general=[];
 for(const part of header.split(',')){
  const token=part.trim().toLowerCase();
  if(token.includes(':')){
   if(/^(max-snippet|max-image-preview|max-video-preview|unavailable_after)\s*:/.test(token))continue;
   break;
  }
  general.push(token);
 }
 const recognized=directives(general.join(','));
 return recognized.length?recognized:null;
}
export async function probeSearchReadiness(request=fetch){
 const [robots,sitemap,...pages]=await Promise.all([
  read('/robots.txt',['text/plain'],request,async r=>{
   const text=await boundedText(r,64*1024);
   if(!/^\s*user-agent\s*:/im.test(text))throw Error('No recognized robots groups');
   return inspectRobots(text);
  }),
  read('/sitemap.xml',['application/xml','text/xml'],request,async r=>inspectSitemap(await boundedText(r,512*1024))),
  ...landingPaths.map(path=>read(path,['text/html'],request,async r=>{
   const header=r.headers.get('x-robots-tag');
   let html=null;
   try{html=inspectLandingHtml(await boundedText(r,512*1024),path);}catch{}
   // A scoped header must never be presented as global policy.
   const headerTokens=generalHeaderTokens(header);
   return {xRobotsTagPresent:header!==null,headerTokens,html}; // Header observation remains available even when static HTML evidence fails.
  }))
 ]);
 return {robots,sitemap,pages:pages.map((p,i)=>({path:landingPaths[i],...p}))};
}
