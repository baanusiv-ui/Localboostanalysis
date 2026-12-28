import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,test,vi} from 'vitest';
import {CandidateAdvisor} from '../../src/components/intelligence/CandidateAdvisor';
import {growthWindows,summarizeGrowthIndex} from '../../src/services/growth-index-evidence.mjs';
import {rangeFixture} from '../fixtures/candidate-range';
const owner={ok:true,role:'OWNER',aal:'aal2'},token=async()=>'fixture';
afterEach(cleanup);
test('advisor explicitly reads two scoped GET sources, prioritizes measured prompts and clears on date change',async()=>{
 const data={ok:true,source:'Windsor.ai',syncMode:'manual_import',...growthWindows(),...summarizeGrowthIndex({search:{state:'reported',current:5,previous:10}})};
 const f=vi.fn(async(url:unknown,init?:RequestInit)=>{
  expect(init?.method??'GET').toBe('GET');expect(init?.headers).toEqual({Authorization:'Bearer fixture'});
  return {ok:true,json:async()=>String(url).includes('/range?')?rangeFixture(url,day=>({ok:true,day,state:'missing',authoritative:false,snapshot:null})):data} as Response;
 });
 const nav=vi.fn();render(<CandidateAdvisor access={owner} token={token} scopeKey="one" onNavigate={nav} fetchImpl={f}/>);
 expect(f).not.toHaveBeenCalled();
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Review evidence'})));
 expect(f).toHaveBeenCalledTimes(2);expect(screen.getByText('Review decline in search visibility')).toBeTruthy();
 expect(screen.getByText(/1 measured review prompts · 5 evidence checks/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Open Search Intelligence'}));expect(nav).toHaveBeenCalledWith('Search Intelligence');
 fireEvent.change(screen.getByLabelText('Comparison period end (IST)'),{target:{value:''}});expect(screen.queryByText('Review decline in search visibility')).toBeNull();
});
test('lower assurance does not read anything',()=>{
 const f=vi.fn();render(<CandidateAdvisor access={{...owner,aal:'aal1'}} token={token} scopeKey="one" onNavigate={()=>{}} fetchImpl={f}/>);
 expect(screen.getByText('Verified owner sign-in required.')).toBeTruthy();expect(f).not.toHaveBeenCalled();
});
