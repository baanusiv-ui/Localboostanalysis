import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,test,vi} from 'vitest';
import {BrandObservations} from '../../src/components/intelligence/BrandObservations';
import {ApprovedEvidence} from '../../src/components/intelligence/ApprovedEvidence';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const token=async()=>'fixture';
const request=(body:unknown)=>vi.fn(async()=>({ok:true,json:async()=>body} as Response));
test('monthly report is opt-in and only displays reviewed citations and answered denominators',async()=>{
 const sample={queryId:'q1',query:'Coffee nearby?',language:'en',engine:'Example',model:'Model',version:'1.0',geography:'Namakkal',observedAt:'2025-01-01T00:00:00.000Z',state:'mentioned',citations:['https://example.org/path'],evidenceRef:'r1'};
 const doc={organizationId:'paanagam',outletId:'branch_valayapatty',month:'2025-01',schemaVersion:1,source:'reviewed_manual_observation',approvedAt:'2024-11-01T00:00:00.000Z',reviewedAt:'2025-02-01T00:00:00.000Z',approvalRef:'owner1',setId:'set1',
  samples:[sample,{...sample,query:'Blocked?',queryId:'q2',evidenceRef:'r2',state:'blocked',citations:null}]};
 const f=request({ok:true,periods:['2025-01','2024-12'],reports:[{state:'reported',report:doc},{state:'missing',report:null}]});
 render(<BrandObservations token={token} fetchImpl={f}/>);
 expect(f).not.toHaveBeenCalled();
 fireEvent.change(screen.getByLabelText(/Month \(IST\)/),{target:{value:'2025-01'}});
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Read monthly observations'})));
 expect(screen.getByText(/1 answers from 2 planned samples/)).toBeTruthy();
 expect(screen.getByText(/Net mention change unavailable/)).toBeTruthy();
 expect(screen.getByText('https://example.org/path')).toBeTruthy();
 expect(screen.getByText(/Historical evidence/)).toBeTruthy();
 fireEvent.change(screen.getByLabelText(/Month \(IST\)/),{target:{value:'2025-02'}});
 expect(screen.queryByText('https://example.org/path')).toBeNull();
});
test('lookup refuses mismatched response and stale values',async()=>{
 const body={kind:'targets',state:'reported',source:'pos',observedAt:new Date().toISOString(),approvalRef:'r',lines:['private']};
 const f=request(body);vi.stubGlobal('fetch',f);
 render(<ApprovedEvidence section="Executive Dashboard" token={token}/>);
 expect(f).not.toHaveBeenCalled();
 const read=()=>act(async()=>fireEvent.click(screen.getByRole('button',{name:'Closed-period profit'})));
 await read();expect(screen.getByRole('alert')).toBeTruthy();expect(screen.queryByText('private')).toBeNull();
 body.kind='finance';body.state='stale';body.lines=[];
 await read();expect(screen.getByText(/Snapshot is stale/)).toBeTruthy();
 body.state='missing';await read();expect(screen.getByText(/No approved snapshot/)).toBeTruthy();
});

test('SmartConnect shows only fresh hourly counts and expires while open',async()=>{
 vi.useFakeTimers();
 try{
  vi.stubGlobal('fetch',request({kind:'footfall',state:'reported',source:'smartconnect',observedAt:new Date().toISOString(),approvalRef:'ref',
   lines:['IN 1 · OUT 0','Camera health unavailable'],hourly:[{hour:'00',entries:1,exits:0}]}));
  render(<ApprovedEvidence section="CCTV & SmartConnect" token={token}/>);
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Hourly occupancy'})));
  expect(screen.getByText('00:00')).toBeTruthy();
  act(()=>vi.advanceTimersByTime(300001));
  expect(screen.queryByText('00:00')).toBeNull();
  expect(screen.getByText(/Snapshot is stale/)).toBeTruthy();
 }finally{vi.useRealTimers();}
});

test('one workflow snapshot separates schedules, history, recovery and review events',async()=>{
 const f=request({kind:'workflows',state:'reported',source:'pbos',observedAt:new Date().toISOString(),approvalRef:'a',
  scheduleCount:1,runCount:2,failures:[1],lines:['Disabled schedule','Successful run','Failed run','Pending event']});
 vi.stubGlobal('fetch',f);
 const props={token,section:'Automation Centre'};
 const {rerender}=render(<ApprovedEvidence {...props} view="schedules"/>);
 await act(async()=>fireEvent.click(screen.getByText('Schedule and run records')));
 expect(screen.getByText('Disabled schedule')).toBeTruthy();
 rerender(<ApprovedEvidence {...props} view="history"/>);
 expect(screen.getByText('Successful run')).toBeTruthy();
 rerender(<ApprovedEvidence {...props} view="recovery"/>);
 expect(screen.queryByText('Successful run')).toBeNull();
 expect(screen.getByText('Failed run')).toBeTruthy();
 rerender(<ApprovedEvidence {...props} view="workflows"/>);
 expect(screen.getByText('Pending event')).toBeTruthy();
 expect(f).toHaveBeenCalledTimes(1);
});
