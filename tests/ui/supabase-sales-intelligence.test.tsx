import React from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SupabaseSalesIntelligence } from '../../src/components/sales/SupabaseSalesIntelligence';
import {istDateKey,addDays} from '../../src/lib/executiveDashboard';
import {rangeFixture,missingFixture} from '../fixtures/candidate-range';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const owner = {ok:true,role:'OWNER',aal:'aal2'};
const token = async () => 'token';
function fixture(calls:string[], missing=false):typeof fetch {
  return (async (url:string, init?:RequestInit) => {
    calls.push(url+'|'+(init?.headers as Record<string,string>).Authorization);
    return {ok:true,status:200,json:async()=>rangeFixture(url,day=>missing?missingFixture(day):{ok:true,day,state:'candidate',authoritative:false,revision:1,publishedAt:new Date().toISOString(),snapshot:{totals:{bills:2,netRevenuePaise:8000},hourlySales:[{hour:5,bills:2}]}})} as Response;
  }) as unknown as typeof fetch;
}
describe('candidate Sales Intelligence',()=>{
  test('today reads one authorized snapshot and renders INR, transaction peak and candidate warning',async()=>{
    const calls:string[]=[];
    render(<SupabaseSalesIntelligence token={token} access={owner} scopeKey="outlet:1" fetchImpl={fixture(calls)}/>);
    await waitFor(()=>expect(within(screen.getByRole('region',{name:'Sales KPIs'})).getByText('₹80')).toBeTruthy());
    const kpis=within(screen.getByRole('region',{name:'Sales KPIs'}));
    expect(kpis.getByText('₹40')).toBeTruthy();
    expect(kpis.getByText('5 AM')).toBeTruthy();
    expect(screen.getByText(/Trial and commercial sales are not separately identified/)).toBeTruthy();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('|Bearer token');
    fireEvent.click(screen.getByRole('radio',{name:/7 Days/i}));
    await waitFor(()=>expect(calls.length).toBe(2));
  });
  test('missing snapshots do not become zero sales',async()=>{
    render(<SupabaseSalesIntelligence token={token} access={owner} scopeKey="outlet:1" fetchImpl={fixture([],true)}/>);
    await waitFor(()=>expect(screen.getByText('No reported sales for this period.')).toBeTruthy());
    expect(screen.queryByText('₹0')).toBeNull();
  });
  test('non-owner or no MFA makes no POS exchange requests',()=>{
    const calls:string[]=[];
    render(<SupabaseSalesIntelligence token={token} access={{ok:true,role:'OWNER',aal:'aal1'}} scopeKey="outlet:1" fetchImpl={fixture(calls)}/>);
    expect(screen.getByText(/requires verified owner sign-in/)).toBeTruthy();
    expect(calls).toHaveLength(0);
  });
});

test('period changes cancel a slow read, and a refresh clears old CSV and retries',async()=>{
 let slowResolve!:(response:Response)=>void;
 const slow=new Promise<Response>(r=>{slowResolve=r;});
 let oldSignal:AbortSignal|undefined|null;
 let calls=0;
 const fetchImpl=async(url:RequestInfo|URL,init?:RequestInit)=>{
  calls++;
  if(calls===1){oldSignal=init?.signal;return slow;}
  if(calls===3)return new Response(JSON.stringify({ok:false}),{status:503});
  return fixture([])(url,init);
 };
 const {act}=await import('@testing-library/react');
 render(<SupabaseSalesIntelligence token={token} access={owner} scopeKey="outlet:1" fetchImpl={fetchImpl}/>);
 await waitFor(()=>expect(calls).toBe(1));
 fireEvent.click(screen.getByRole('radio',{name:'Yesterday'}));
 await screen.findByRole('link',{name:'Download current period daily CSV'});
 expect(oldSignal?.aborted).toBe(true);
 const before=screen.getByRole('link',{name:'Download current period daily CSV'}).getAttribute('href');
 await act(async()=>{slowResolve(new Response(JSON.stringify({ok:false}),{status:503}));await slow;});
 expect(screen.getByRole('link',{name:'Download current period daily CSV'}).getAttribute('href')).toBe(before);
 fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
 expect(screen.queryByRole('link',{name:'Download current period daily CSV'})).toBeNull();
 await screen.findByText(/failed reads/);
 fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
 await screen.findByRole('link',{name:'Download current period daily CSV'});
 expect(calls).toBe(4);
});

test('daily-record drilldown starts the read-only detail at the selected business date',async()=>{
 const day=addDays(istDateKey(),-2);
 const calls:string[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:unknown,init?:RequestInit)=>{
  calls.push(String(url));expect(init?.method??'GET').toBe('GET');
  return new Response(JSON.stringify(missingFixture(new URL(String(url),'http://fixture').searchParams.get('day')!)));
 }));
 render(<SupabaseSalesIntelligence token={token} access={owner} scopeKey="outlet:1" fetchImpl={fixture([])}/>);
 fireEvent.click(screen.getByRole('radio',{name:'7 Days'}));
 await screen.findByRole('link',{name:'Download current period daily CSV'});
 fireEvent.click(screen.getByText('Daily records'));
 fireEvent.click(screen.getByRole('button',{name:day}));
 expect((screen.getByLabelText('Business date (IST)') as HTMLInputElement).value).toBe(day);
 await screen.findByText(/No snapshot published for this date/);
 const other=addDays(day,-1);
 fireEvent.change(screen.getByLabelText('Business date (IST)'),{target:{value:other}});
 await waitFor(()=>expect(calls).toHaveLength(2));
 expect((screen.getByLabelText('Business date (IST)') as HTMLInputElement).value).toBe(other);
 fireEvent.click(screen.getByRole('button',{name:day}));
 await waitFor(()=>expect(calls).toHaveLength(3));
 expect((screen.getByLabelText('Business date (IST)') as HTMLInputElement).value).toBe(day);
 await screen.findByText(/No snapshot published for this date/);
 expect(calls).toEqual([day,other,day].map(d=>'/api/candidate/pos-exchange/daily?day='+d));
});
