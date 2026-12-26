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
