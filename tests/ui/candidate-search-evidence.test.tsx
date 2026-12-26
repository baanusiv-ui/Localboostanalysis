import React from 'react';
import {afterEach,expect,test,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {CandidateSearchEvidence,parseSearchReport} from '../../src/components/intelligence/CandidateSearchEvidence';
afterEach(cleanup);
const owner={ok:true,role:'OWNER',aal:'aal2'};
const report={ok:true,source:'Windsor.ai',syncMode:'manual_import',searchconsole:{startDate:'2026-12-14',endDate:'2026-12-19',retrievedAt:'2026-12-21T08:30:00Z',clicks:0,impressions:13,position:5.2308},googleanalytics4:null};
test('source period report validates nulls and rejects malformed metrics',()=>{expect(parseSearchReport({...report,searchconsole:null}).searchconsole).toBeNull();expect(()=>parseSearchReport({...report,searchconsole:{...report.searchconsole,clicks:-1}})).toThrow();});
test('shows imported search counts without presenting unmeasured AI scores or absent GA4 as zero',async()=>{const fetchImpl=vi.fn(async()=>({ok:true,json:async()=>report} as Response));render(<CandidateSearchEvidence access={owner} token={async()=> 'test'} scopeKey="outlet" onSettings={()=>{}} fetchImpl={fetchImpl}/>);await waitFor(()=>expect(screen.getByText('13')).toBeTruthy());expect(screen.getByText('No imported GA4 report.')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'GEO'}));expect(screen.getByText('Direct observation required')).toBeTruthy();expect(screen.queryByText('13')).toBeNull();});
test('denies unverified owner without a data request',()=>{const fetchImpl=vi.fn();render(<CandidateSearchEvidence access={{...owner,aal:'aal1'}} token={async()=> 'test'} scopeKey="outlet" onSettings={()=>{}} fetchImpl={fetchImpl}/>);expect(screen.getByRole('status')).toBeTruthy();expect(fetchImpl).not.toHaveBeenCalled();});

test('website keeps reporting periods separate and handles measured zero clicks',async()=>{
 const fetchImpl=vi.fn(async()=>({ok:true,json:async()=>({...report,googleanalytics4:{...report.searchconsole,sessions:2,pageViews:5}})} as Response));
 render(<CandidateSearchEvidence website access={owner} token={async()=> 'test'} scopeKey="outlet" onSettings={()=>{}} fetchImpl={fetchImpl}/>);
 expect(await screen.findByText('0.00%')).toBeTruthy();
 expect(screen.getByText('2.50')).toBeTruthy();
 expect(screen.getByText(/96degree.co.in/)).toBeTruthy();
});
