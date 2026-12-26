import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {SearchReadinessEvidence} from '../../src/components/intelligence/SearchReadinessEvidence';

test('manual public search check shows named directives and distinguishes absent sitemap entry from failed read',async()=>{
 const names=['Googlebot','Bingbot','Applebot','OAI-SearchBot','PerplexityBot','GPTBot','Google-Extended','ClaudeBot'];
 const response={checkedAt:new Date().toISOString(),robots:{status:200,evidence:names.map(agent=>({agent,namedGroup:true,allowRoot:true,disallowRoot:agent==='GPTBot'}))},
 sitemap:{status:200,evidence:{reportedUrls:1,landing:[{path:'/en/menu',listed:true},{path:'/valayapatty-cafe',listed:false}]}},
 pages:[{path:'/en/menu',status:200,evidence:{xRobotsTagPresent:false}},{path:'/valayapatty-cafe',status:null,evidence:null}]};
 const f=vi.fn(async()=>({ok:true,json:async()=>response} as Response));
 try{
  render(<SearchReadinessEvidence token={async()=>'fixture'} fetchImpl={f}/>);
  expect(f).not.toHaveBeenCalled();
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Check public search readiness'}));});
  expect(f).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Both Allow: \/ and Disallow: \/ found/)).toBeTruthy();
  expect(screen.getByText(/Not listed in sampled sitemap/)).toBeTruthy();
  expect(screen.getByText(/Page header evidence unavailable/)).toBeTruthy();
  expect(screen.getByText(/Does not verify effective crawler access/)).toBeTruthy();
 }finally{cleanup();}
});

test('static metadata observations show localized URL differences without claiming schema validity',async()=>{
 const names=['Googlebot','Bingbot','Applebot','OAI-SearchBot','PerplexityBot','GPTBot','Google-Extended','ClaudeBot'];
 const response={checkedAt:new Date().toISOString(),robots:{status:200,evidence:names.map(agent=>({agent,namedGroup:true,allowRoot:true,disallowRoot:false}))},
 sitemap:{status:200,evidence:{reportedUrls:1,landing:[{path:'/en/menu',listed:true},{path:'/valayapatty-cafe',listed:false}]}},
 pages:[{path:'/en/menu',status:200,evidence:{xRobotsTagPresent:false,html:{canonical:'self',baseHrefPresent:false,alternates:[{language:'ta',observedTag:'ta-in',state:'expected_menu_target'},{language:'en',observedTag:'en-in',state:'expected_menu_target'},{language:'hi',observedTag:'hi-in',state:'different_menu_target'},{language:'x-default',observedTag:null,state:'missing'}],otherAlternateCount:0,jsonLd:{scripts:1,validJson:1,invalidJson:0,observedTypes:['Menu']}}}},{path:'/valayapatty-cafe',status:200,evidence:{xRobotsTagPresent:false,html:null}}]};
 const f=vi.fn(async()=>({ok:true,json:async()=>response} as Response));
 try{render(<SearchReadinessEvidence token={async()=>'fixture'} fetchImpl={f}/>);
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check public search readiness'})));
 expect(screen.getByText('Static canonical: Self URL')).toBeTruthy();
 expect(screen.getByText(/hreflang hi-in: Different localized menu URL/)).toBeTruthy();
 expect(screen.getByText(/Recognized literal types: Menu/)).toBeTruthy();
 expect(screen.getByText(/Static HTML metadata not verified/)).toBeTruthy();
 expect(screen.getByText(/reciprocal alternate links and schema validity are not verified/)).toBeTruthy();
 }finally{cleanup();}
});
