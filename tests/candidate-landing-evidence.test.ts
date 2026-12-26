import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectLandingHtml} from '../src/services/candidate-landing-evidence.mjs';
import {probeSearchReadiness} from '../src/services/candidate-search-readiness.mjs';
const html=`<!doctype html><html><head><link rel="CANONICAL" href="https://96degree.co.in/en/menu"/><link rel="alternate" hreflang="en-IN" href="/en/menu"><link rel="alternate" hreflang="ta-IN" href="/ta/menu"><link rel="alternate" hreflang="hi-IN" href="/wrong"><link rel="alternate" hreflang="x-default" href="/en/menu"><!-- <link rel="canonical" href="https://fake.example"> --><script type="text/javascript">const example='<link rel="canonical" href="https://fake.example">';</script><script type="application/ld+json">{"@graph":[{"@type":"CafeOrCoffeeShop","name":"secret fixture"},{"@type":["Menu","Unrecognized"]}]}</script><script type="application/ld+json">{broken</script></head><body><link rel="canonical" href="https://fake.example"><template><script type="application/ld+json">{"@type":"Restaurant"}</script></template></body></html>`;
test('static parser reads explicit head links and safe literal JSON types, ignoring comments and inert template',()=>{
 const r=inspectLandingHtml(html,'/en/menu');
 assert.equal(r.canonical,'self');
 assert.deepEqual(r.alternates.map(a=>a.observedTag),['ta-in','en-in','hi-in','x-default']);
 assert.deepEqual(r.alternates.map(a=>a.state),['expected_menu_target','expected_menu_target','different_menu_target','self']);
 assert.deepEqual(r.jsonLd,{scripts:2,validJson:1,invalidJson:1,observedTypes:['CafeOrCoffeeShop','Menu']});
 assert.ok(!JSON.stringify(r).includes('secret fixture'));assert.ok(!JSON.stringify(r).includes('fake.example'));
});
test('missing/duplicate/invalid/base metadata stays distinct; blank and oversized samples fail',()=>{
 const parse=(body:string)=>inspectLandingHtml('<html><head>'+body+'</head><body></body></html>','/valayapatty-cafe');
 assert.equal(parse('').canonical,'missing');
 assert.equal(parse('<link rel=canonical href="/"><link rel=canonical href="/foo">').canonical,'multiple');
 assert.equal(parse('<link rel=canonical href="javascript:alert(1)">').canonical,'invalid');
 assert.equal(parse('<base href="https://elsewhere.test"><link rel=canonical href="/valayapatty-cafe">').canonical,'unverified_base');
 assert.equal(parse('<link rel="alternate" hreflang="ta" href="/ta"><link rel="alternate" hreflang="TA" href="/ta">').alternates[0].state,'multiple');
 assert.throws(()=>inspectLandingHtml('','/en/menu'));
 assert.throws(()=>inspectLandingHtml('x'.repeat(512*1024+1),'/en/menu'));
 assert.throws(()=>inspectLandingHtml(html,'/other'));
});
test('fixed endpoint retains header result when HTML unavailable and projects only static evidence',async()=>{
 const result=await probeSearchReadiness(async(url:RequestInfo|URL)=>{
  const path=new URL(String(url)).pathname;
  if(path==='/robots.txt')return new Response('User-agent: Googlebot\nAllow: /',{headers:{'Content-Type':'text/plain'}});
  if(path==='/sitemap.xml')return new Response('<urlset><url><loc>https://96degree.co.in/en/menu</loc></url></urlset>',{headers:{'Content-Type':'application/xml'}});
  return new Response(path==='/en/menu'?html:'x'.repeat(512*1024+1),{headers:{'Content-Type':'text/html','X-Robots-Tag':'noindex'}});
 });
 assert.equal(result.pages[0].evidence?.html?.canonical,'self');
 assert.deepEqual(result.pages[1].evidence,{xRobotsTagPresent:true,html:null});
});
