import React from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SupabaseSalesIntelligence } from '../../src/components/sales/SupabaseSalesIntelligence';
afterEach(cleanup);
const owner = {ok:true,role:'OWNER',aal:'aal2'};
const token = async () => 'token';
function fixture(calls:string[], missing=false):typeof fetch {
  return (async (url:string, init?:RequestInit) => {
    const day=new URL(url,'http://test').searchParams.get('day');
    calls.push(day+'|'+(init?.headers as Record<string,string>).Authorization);
    return {ok:true,status:200,json:async()=>missing
      ? {ok:true,day,state:'missing',authoritative:false,snapshot:null}
      : {ok:true,day,state:'candidate',authoritative:false,revision:1,publishedAt:new Date().toISOString(),snapshot:{totals:{bills:2,netRevenuePaise:8000},hourlySales:[{hour:5,bills:2}]}}} as Response;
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
    await waitFor(()=>expect(calls.length).toBe(16));
  });
  test('missing snapshots do not become zero sales',async()=>{
    render(<SupabaseSalesIntelligence token={token} access={owner} scopeKey="outlet:1" fetchImpl={fixture([],true)}/>);
    await waitFor(()=>expect(screen.getByText('No reported sales for this period.')).toBeTruthy());
    expect(screen.queryByText('₹0')).toBeNull();
  });
  test('non-owner or no MFA makes no POS exchange requests',()=>{
    const calls:string[]=[];
    render(<SupabaseSalesIntelligence token={token} access={{ok:true,role:'OWNER',aal:'aal1'}} scopeKey="outlet:1" fetchImpl={fixture(calls)}/>);
    expect(screen.getByText(/requires verified owner MFA/)).toBeTruthy();
    expect(calls).toHaveLength(0);
  });
});
