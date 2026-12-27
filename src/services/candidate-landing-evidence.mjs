import {parse} from 'parse5';
const origin='https://96degree.co.in';
import {landingPaths as acceptedPaths,directives} from './landing-contract.mjs';
const languages=['ta','en','hi','x-default'];
const schemaTypes=['CafeOrCoffeeShop','LocalBusiness','Restaurant','FoodEstablishment','Menu','MenuSection','MenuItem','WebPage'];
const attr=(node,name)=>node.attrs?.find(a=>a.name===name)?.value;
const langTag=node=>(attr(node,'hreflang')??'').trim().toLowerCase();
const languageFor=tag=>languages.includes(tag)?tag:['ta-in','en-in','hi-in'].includes(tag)?tag.slice(0,2):null;
const rel=(node,value)=>(attr(node,'rel')??'').toLowerCase().split(/\s+/).includes(value);
function target(href,path){
 if(typeof href!=='string'||!href.trim()||href.length>1024)return 'invalid';
 try{
  // Resolve relative references against the fixed sampled URL, not an arbitrary <base>.
  const url=new URL(href,origin+path);
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.hash)return 'invalid';
  return url.origin===origin?(url.href===origin+path?'self':'same_origin'):'other_origin';
 }catch{return 'invalid';}
}
function schemaLabels(value,found){
 const nodes=Array.isArray(value)?value:[value];
 for(const node of nodes){
  if(!node||typeof node!=='object'||Array.isArray(node))continue;
  const types=Array.isArray(node['@type'])?node['@type']:[node['@type']];
  for(const t of types)if(schemaTypes.includes(t))found.add(t);
  if(Array.isArray(node['@graph']))for(const item of node['@graph']){
   if(!item||typeof item!=='object'||Array.isArray(item))continue;
   for(const t of Array.isArray(item['@type'])?item['@type']:[item['@type']])if(schemaTypes.includes(t))found.add(t);
  }
 }
}
export function inspectLandingHtml(html,path){
 if(!acceptedPaths.includes(path)||typeof html!=='string'||Buffer.byteLength(html)>512*1024)throw Error('Unexpected landing HTML');
 // Static parse only. Never evaluate scripts or resolve/fetch referenced resources.
 const doc=parse(html,{scriptingEnabled:true,sourceCodeLocationInfo:true});
 const stack=[{node:doc,inHead:false}],links=[],scripts=[];const meta=new Set();let hasBase=false,headPresent=false,visited=0;
 while(stack.length){
  const {node,inHead}=stack.pop();if(++visited>60000)throw Error('HTML node bound exceeded');
  const tag=node.tagName,htmlNode=node.namespaceURI==='http://www.w3.org/1999/xhtml',head=inHead||(htmlNode&&tag==='head');
  if(head&&tag==='head'&&node.sourceCodeLocation)headPresent=true;
  if(head&&htmlNode&&tag==='base'&&attr(node,'href')!==undefined)hasBase=true;
  if(head&&htmlNode&&tag==='meta'&&attr(node,'name')?.trim().toLowerCase()==='robots'){
   for(const token of directives(attr(node,'content')))meta.add(token);
  }
  if(head&&htmlNode&&tag==='link')links.push(node);
  if(htmlNode&&tag==='script'&&(attr(node,'type')??'').trim().toLowerCase()==='application/ld+json')scripts.push(node);
  // Template content is inert; only traverse ordinary document children.
  if(node.childNodes)for(const child of node.childNodes)stack.push({node:child,inHead:head});
 }
 if(!headPresent||links.length>500||scripts.length>100)throw Error('Unsupported landing metadata');
 const classify=href=>hasBase?'unverified_base':target(href,path);
 const canon=links.filter(node=>rel(node,'canonical'));
 const canonical=canon.length===0?'missing':canon.length>1?'multiple':classify(attr(canon[0],'href'));
 const alternateLinks=links.filter(node=>rel(node,'alternate')&&attr(node,'hreflang')!==undefined);
 const alternates=languages.map(language=>{
  const hits=alternateLinks.filter(node=>languageFor(langTag(node))===language);
  if(hits.length===0)return {language,state:'missing',observedTag:null};
  if(hits.length!==1)return {language,state:'multiple',observedTag:null};
  const href=attr(hits[0],'href'),state=classify(href);
  if(path.endsWith('/menu')&&['ta','en','hi'].includes(language)&&['self','same_origin'].includes(state)){
   const expected=origin+'/'+language+'/menu';
   return {language,observedTag:langTag(hits[0]),state:new URL(href,origin+path).href===expected?'expected_menu_target':'different_menu_target'};
  }
  return {language,state,observedTag:langTag(hits[0])};
 });
 const faq={blocks:0,questions:[],truncated:false},seen=new Set();
 const found=new Set();let validJson=0,invalidJson=0;
 for(const script of scripts.reverse()){
  try{
   if(attr(script,'src')!==undefined)throw Error('External JSON-LD');
   const raw=(script.childNodes??[]).filter(n=>n.nodeName==='#text').map(n=>n.value).join('');
   const value=JSON.parse(raw);
   if(!value||typeof value!=='object')throw Error('JSON-LD must be object or array');
   schemaLabels(value,found);inspectFaq(value,faq,seen);validJson++;
  }catch{invalidJson++;}
 }
 return {faq,metaRobots:[...meta],canonical,baseHrefPresent:hasBase,alternates,otherAlternateCount:alternateLinks.filter(node=>!languageFor(langTag(node))).length,
  jsonLd:{scripts:scripts.length,validJson,invalidJson,observedTypes:schemaTypes.filter(t=>found.has(t))}};
}

// Return ordinal findings only. Never expose raw page content or embedded payloads.
function inspectFaq(value,faq,seen){
 const list=v=>Array.isArray(v)?v:[v];
 const typed=(v,type)=>list(v?.['@type']).includes(type);
 const text=v=>typeof v==='string'?v.trim().replace(/\s+/g,' '):'';
 for(const root of list(value)){
  for(const item of [root,...list(root?.['@graph'])]){
   if(!typed(item,'FAQPage'))continue;
   faq.blocks++;
   for(const q of list(item.mainEntity??[])){
    if(faq.questions.length>=100){faq.truncated=true;return;}
    const name=text(q?.name).normalize('NFKC').toLowerCase();
    const answered=list(q?.acceptedAnswer).some(a=>typed(a,'Answer')&&text(a.text));
    const valid=typed(q,'Question')&&name;
    faq.questions.push(!valid?'invalid_question':seen.has(name)?'duplicate':answered?'answer_present':'missing_answer');
    if(valid)seen.add(name);
   }
  }
 }
}
