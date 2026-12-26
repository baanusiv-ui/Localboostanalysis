import {rangeFixture,missingFixture} from '../fixtures/candidate-range';
import React from 'react';
import {afterEach,test,expect} from 'vitest';
import {render,cleanup,screen,fireEvent} from '@testing-library/react';
import {OwnerReport} from '../../src/components/executive/OwnerReport';
import {addDays,istDateKey} from '../../src/lib/executiveDashboard';
afterEach(cleanup);
test('weekly CSV preserves missing days, recorded zero and stays free of tokens',async()=>{
 const fetchImpl=async(url:RequestInfo|URL)=>{
  return {ok:true,json:async()=>rangeFixture(url,day=>day===addDays(istDateKey(Date.now()),-1)?
    {ok:true,state:'candidate',authoritative:false,revision:1,publishedAt:new Date().toISOString(),day,
     snapshot:{totals:{bills:0,netRevenuePaise:0,grossCollectedPaise:0}}}:
    missingFixture(day))} as Response;
 };
 render(<OwnerReport token={async()=>'private-token'} fetchImpl={fetchImpl}/>);
 fireEvent.click(screen.getByText('Run weekly POS report'));
 const csv=decodeURIComponent((await screen.findByRole('link')).getAttribute('href')!);
 expect(csv).toContain(',0.00,0,reported');
 expect(csv.match(/,,,missing/g)).toHaveLength(6);
 expect(csv).not.toContain('private-token');
});
test('withholds export on failed exchange',async()=>{
 render(<OwnerReport token={async()=>null}/>);
 fireEvent.click(screen.getByText('Run weekly POS report'));
 expect(await screen.findByText(/Report unavailable/)).toBeTruthy();
 expect(screen.queryByRole('link')).toBeNull();
});

test('failed weekly report offers direct retry without exposing an export',async()=>{
 let tokenReads=0;
 const token=async()=>{tokenReads++;return null;};
 render(<OwnerReport token={token}/>);
 fireEvent.click(screen.getByText('Run weekly POS report'));
 const retry=await screen.findByRole('button',{name:'Retry weekly report'});
 const before=tokenReads;
 fireEvent.click(retry);
 await screen.findByRole('button',{name:'Retry weekly report'});
 expect(tokenReads).toBeGreaterThan(before);
 expect(screen.queryByRole('link')).toBeNull();
});

test('weekly report excludes today and marks pre-day-end publication unverified',async()=>{
 const today=istDateKey(Date.now()),yesterday=addDays(today,-1),twoDays=addDays(today,-2);
 const fetchImpl=async(url:RequestInfo|URL)=>{
  const q=new URL(String(url),'http://fixture');expect(q.searchParams.get('end')).toBe(yesterday);
  expect(q.searchParams.get('start')).toBe(addDays(today,-14));
  return {ok:true,json:async()=>rangeFixture(url,day=>day===yesterday||day===twoDays?
    {ok:true,state:'candidate',authoritative:false,revision:2,publishedAt:day===yesterday?new Date().toISOString():day+'T00:00:00Z',day,
      snapshot:{totals:{bills:1,netRevenuePaise:1500,grossCollectedPaise:1500}}}:missingFixture(day))} as Response;
 };
 render(<OwnerReport token={async()=>'fixture'} fetchImpl={fetchImpl}/>);
 fireEvent.click(screen.getByText('Run weekly POS report'));
 const csv=decodeURIComponent((await screen.findByRole('link')).getAttribute('href')!);
 expect(csv).toContain(yesterday+',15.00,1,reported,pos_candidate_exchange,2,');
 expect(csv).toContain(twoDays+',,,unverified,pos_candidate_exchange,,');
 expect(screen.getByText(/Partial reported period/)).toBeTruthy();
});
