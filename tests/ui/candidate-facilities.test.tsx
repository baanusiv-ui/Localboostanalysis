import React from 'react';
import {afterEach,expect,test,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {CandidateFacilities,parseFacilityRows} from '../../src/components/intelligence/CandidateFacilities';
afterEach(cleanup);
const access={ok:true,role:'OWNER',aal:'aal2'};
const token=async()=> 'fixture';
test('rejects cross-kind response',()=>expect(()=>parseFacilityRows({ok:true,source:'owner_manual',rows:[{kind:'equipment'}]},'housekeeping')).toThrow());
test('does not request data without MFA',()=>{const fetchImpl=vi.fn();render(<CandidateFacilities kind="equipment" access={{...access,aal:'aal1'}} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);expect(screen.getByRole('status')).toBeTruthy();expect(fetchImpl).not.toHaveBeenCalled();});
test('unavailable schema is explicitly unavailable and submission disabled',async()=>{const fetchImpl=vi.fn(async()=>({ok:false} as Response));render(<CandidateFacilities kind="housekeeping" access={access} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);await waitFor(()=>expect(screen.getByText('Facility record store not available')).toBeTruthy());expect((screen.getByRole('button',{name:'Record observation'}) as HTMLButtonElement).disabled).toBe(true);});
test('verified empty list enables manual housekeeping entry',async()=>{const fetchImpl=vi.fn(async()=>({ok:true,json:async()=>({ok:true,source:'owner_manual',rows:[]})} as Response));render(<CandidateFacilities kind="housekeeping" access={access} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);await waitFor(()=>expect(screen.getByText('No facility observations recorded yet')).toBeTruthy());expect((screen.getByRole('button',{name:'Record observation'}) as HTMLButtonElement).disabled).toBe(false);fireEvent.change(screen.getByLabelText('Item / task'),{target:{value:'Clean counter'}});expect((screen.getByLabelText('Item / task') as HTMLInputElement).value).toBe('Clean counter');});

test('validation rejection unlocks draft; uncertain retry preserves event ID and body',async()=>{
 const sent:string[]=[];let outcome=400;
 const fetchImpl=vi.fn(async(_url:unknown,init?:RequestInit)=>{
  if(init?.method!=='POST')return {ok:true,json:async()=>({ok:true,source:'owner_manual',rows:[]})} as Response;
  sent.push(String(init.body));
  if(outcome===503)throw Error('Network unavailable');
  return {ok:false,status:outcome,json:async()=>({ok:false})} as Response;
 });
 const uuid=vi.spyOn(crypto,'randomUUID').mockReturnValue('10000000-0000-4000-8000-000000000001');
 try{
  render(<CandidateFacilities kind="housekeeping" access={access} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);
  await waitFor(()=>expect(screen.getByText('No facility observations recorded yet')).toBeTruthy());
  fireEvent.change(screen.getByLabelText('Item / task'),{target:{value:'Clean counter'}});
  fireEvent.change(screen.getByLabelText('Zone / responsible team'),{target:{value:'Counter'}});
  fireEvent.click(screen.getByRole('button',{name:'Record observation'}));
  await waitFor(()=>expect(screen.getByText('Observation rejected. Correct the fields and submit again.')).toBeTruthy());
  expect((screen.getByLabelText('Item / task') as HTMLInputElement).matches(':disabled')).toBe(false);
  fireEvent.change(screen.getByLabelText('Item / task'),{target:{value:'Clean front counter'}});
  outcome=503;
  fireEvent.click(screen.getByRole('button',{name:'Record observation'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Retry same observation'})).toBeTruthy());
  await waitFor(()=>expect((screen.getByRole('button',{name:'Retry same observation'}) as HTMLButtonElement).disabled).toBe(false));
  expect((screen.getByLabelText('Item / task') as HTMLInputElement).matches(':disabled')).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Retry same observation'}));
  await waitFor(()=>expect(sent.length).toBe(3));
  expect(sent[1]).toBe(sent[2]);expect(JSON.parse(sent[1]).title).toBe('Clean front counter');
 }finally{uuid.mockRestore();}
});

test('equipment breakdown submits structured observation and preserves unknown historical duration',async()=>{
 const sent:Record<string,unknown>[]=[];
 const existing={eventId:'10000000-0000-4000-8000-000000000009',kind:'equipment',category:'Breakdown',title:'Old observation',zone:'Kitchen',status:'OPEN',dueDate:null,notes:'Old notes',kwh:null,recordedAt:'2026-12-21T00:00:00Z'};
 const fetchImpl=vi.fn(async(_url:unknown,init?:RequestInit)=>{
  if(init?.method==='POST'){const payload=JSON.parse(String(init.body));sent.push(payload);return {ok:true,json:async()=>({ok:true,eventId:payload.eventId})} as Response;}
  return {ok:true,json:async()=>({ok:true,source:'owner_manual',rows:[existing]})} as Response;
 });
 render(<CandidateFacilities kind="equipment" access={access} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);
 await waitFor(()=>expect(screen.getByText('Old observation')).toBeTruthy());
 expect(screen.getByText(/0 of 1 breakdown observations have structured downtime/)).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Category'),{target:{value:'Breakdown'}});
 fireEvent.change(screen.getByLabelText('Item / task'),{target:{value:'Boiler'}});
 fireEvent.change(screen.getByLabelText('Zone / responsible team'),{target:{value:'Kitchen'}});
 fireEvent.change(screen.getByLabelText('Downtime minutes'),{target:{value:'45'}});
 fireEvent.change(screen.getByLabelText('Severity'),{target:{value:'HIGH'}});
 fireEvent.change(screen.getByLabelText('Observed cause'),{target:{value:'Heater failed'}});
 fireEvent.change(screen.getByLabelText('Corrective action'),{target:{value:'Inspection requested'}});
 fireEvent.click(screen.getByRole('button',{name:'Record observation'}));
 await waitFor(()=>expect(sent.length).toBe(1));
 expect(sent[0].breakdown).toEqual({downtimeMinutes:45,severity:'HIGH',cause:'Heater failed',correctiveAction:'Inspection requested'});
});

test('equipment history distinguishes zero downtime from missing measurements',async()=>{
 const row={kind:'equipment',category:'Breakdown',title:'Boiler',zone:'Kitchen',status:'OPEN',notes:'',dueDate:null,kwh:null,recordedAt:'2026-12-21T00:00:00Z'};
 const rows=[{...row,eventId:'a',breakdown:{downtimeMinutes:0,severity:'HIGH',cause:'Intermittent fault',correctiveAction:'Inspected'}},{...row,eventId:'b'}];
 const fetchImpl=async()=>({ok:true,json:async()=>({ok:true,source:'owner_manual',rows})} as Response);
 render(<CandidateFacilities kind="equipment" access={access} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);
 expect(await screen.findByText(/1 of 2 breakdown observations/)).toBeTruthy();
 const history=screen.getAllByRole('row');
 expect(history[1].children[7].textContent).toBe('0');
 expect(history[2].children[7].textContent).toBe('Not recorded');
});

test('filters stored observations and clears only unsaved entry',async()=>{
 const row={eventId:'a',kind:'housekeeping',category:'Cleaning task',title:'Clean counter',zone:'Front',status:'OPEN',dueDate:null,notes:'',kwh:null,recordedAt:'2026-12-21T00:00:00Z'};
 const fetchImpl=vi.fn(async()=>({ok:true,json:async()=>({ok:true,source:'owner_manual',rows:[row]})} as Response));
 render(<CandidateFacilities kind="housekeeping" access={access} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);
 await screen.findByText('Clean counter');
 fireEvent.change(screen.getByLabelText('Search observations'),{target:{value:'missing'}});
 expect(screen.getByText('No matching observations')).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Search observations'),{target:{value:''}});
 expect(screen.getByText('Clean counter')).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Item / task'),{target:{value:'Unsaved'}});
 fireEvent.click(screen.getByRole('button',{name:'Clear unsaved form'}));
 expect((screen.getByLabelText('Item / task') as HTMLInputElement).value).toBe('');
 expect(fetchImpl).toHaveBeenCalledTimes(1);
});

test('known manual closed interval entry uses IST and exact duration; no silent legacy inference',async()=>{
 const sent:Record<string,unknown>[]=[];
 const fetchImpl=vi.fn(async(_url:unknown,init?:RequestInit)=>{
  if(init?.method==='POST'){const p=JSON.parse(String(init.body));sent.push(p);return {ok:true,json:async()=>({ok:true,eventId:p.eventId})} as Response;}
  return {ok:true,json:async()=>({ok:true,source:'owner_manual',rows:[]})} as Response;
 });
 render(<CandidateFacilities kind="equipment" access={access} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);
 await screen.findByText('No facility observations recorded yet');
 fireEvent.change(screen.getByLabelText('Category'),{target:{value:'Breakdown'}});
 fireEvent.change(screen.getByLabelText('Item / task'),{target:{value:'Boiler'}});
 fireEvent.change(screen.getByLabelText('Zone / responsible team'),{target:{value:'Kitchen'}});
 fireEvent.change(screen.getByLabelText('Downtime minutes'),{target:{value:'60'}});
 fireEvent.change(screen.getByLabelText('Observed cause'),{target:{value:'Manual observation'}});
 fireEvent.change(screen.getByLabelText('Corrective action'),{target:{value:'Inspected'}});
 fireEvent.click(screen.getByLabelText(/Record known closed interval/));
 fireEvent.change(screen.getByLabelText('Manual equipment reference'),{target:{value:'boiler-1'}});
 fireEvent.change(screen.getByLabelText('Downtime start (IST)'),{target:{value:'2026-12-26T05:30'}});
 fireEvent.change(screen.getByLabelText('Downtime end (IST)'),{target:{value:'2026-12-26T06:00'}});
 fireEvent.click(screen.getByRole('button',{name:'Record observation'}));
 expect(await screen.findByText(/Enter a valid closed IST interval/)).toBeTruthy();expect(sent).toHaveLength(0);
 fireEvent.change(screen.getByLabelText('Downtime end (IST)'),{target:{value:'2026-12-26T06:30'}});
 fireEvent.click(screen.getByRole('button',{name:'Record observation'}));
 await waitFor(()=>expect(sent).toHaveLength(1));
 expect(sent[0].downtimeInterval).toEqual({version:1,assetReference:'BOILER-1',startAt:'2026-12-26T00:00:00.000Z',endAt:'2026-12-26T01:00:00.000Z'});
});

test('explicit cumulative reading stores manual reference, cycle and IST observation separately',async()=>{
 const sent:Record<string,unknown>[]=[];
 const fetchImpl=vi.fn(async(_url:unknown,init?:RequestInit)=>{
  if(init?.method==='POST'){const p=JSON.parse(String(init.body));sent.push(p);return {ok:true,json:async()=>({ok:true,eventId:p.eventId})} as Response;}
  return {ok:true,json:async()=>({ok:true,source:'owner_manual',rows:[]})} as Response;
 });
 render(<CandidateFacilities kind="equipment" access={access} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);
 await screen.findByText('No facility observations recorded yet');
 fireEvent.change(screen.getByLabelText('Category'),{target:{value:'Energy reading'}});
 fireEvent.change(screen.getByLabelText('Item / task'),{target:{value:'Main meter'}});
 fireEvent.change(screen.getByLabelText('Zone / responsible team'),{target:{value:'Kitchen'}});
 fireEvent.change(screen.getByLabelText('Recorded energy (kWh)'),{target:{value:'0'}});
 fireEvent.click(screen.getByLabelText(/Known cumulative meter reading/));
 fireEvent.change(screen.getByLabelText('Manual meter reference'),{target:{value:'main-1'}});
 fireEvent.change(screen.getByLabelText(/Counter cycle/),{target:{value:'cycle-1'}});
 fireEvent.change(screen.getByLabelText('Meter observation (IST)'),{target:{value:'2026-12-26T05:30'}});
 fireEvent.click(screen.getByRole('button',{name:'Record observation'}));
 await waitFor(()=>expect(sent).toHaveLength(1));
 expect(sent[0].kwh).toBe(0);
 expect(sent[0].meterObservation).toEqual({version:1,meterReference:'MAIN-1',counterCycle:'CYCLE-1',observedAt:'2026-12-26T00:00:00.000Z'});
});

test('observation review prompt drills into the exact recorded event without inferring closure',async()=>{
 const row={eventId:'a',kind:'housekeeping',category:'Cleaning task',title:'Clean counter',zone:'Front',status:'FAIL',dueDate:'2026-12-21',notes:'',kwh:null,recordedAt:'2026-12-20T00:00:00Z'};
 const rows=[row,{...row,eventId:'b',title:'Clean tables',status:'COMPLETED'}];
 const fetchImpl=vi.fn(async()=>({ok:true,json:async()=>({ok:true,source:'owner_manual',rows})} as Response));
 render(<CandidateFacilities kind="housekeeping" access={access} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);
 const button=await screen.findByRole('button',{name:'View observation'});
 fireEvent.click(button);
 expect(screen.queryByText('Clean tables')).toBeNull();
 expect(screen.getByText(/History filtered to one recorded observation/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Show all observations'}));
 expect(screen.getByText('Clean tables')).toBeTruthy();
 expect(fetchImpl).toHaveBeenCalledTimes(1);
});

test('correction retains audit rows, refreshes and counts only the successor',async()=>{
 const original={kind:'equipment',eventId:'10000000-0000-4000-8000-000000000001',category:'Inspection',title:'Door',zone:'Kitchen',status:'OPEN',notes:'',dueDate:null,kwh:null,recordedAt:new Date().toISOString()};
 const rows=[original];
 const fetchImpl=async(_:unknown,init?:RequestInit)=>{
  if(init?.method==='POST'){
   const body=JSON.parse(String(init.body));
   expect(body.corrects).toBe(original.eventId);
   expect(body.eventId).not.toBe(original.eventId);
   rows.unshift({...body,recordedAt:new Date().toISOString()});
   return new Response(JSON.stringify({ok:true,eventId:body.eventId}));
  }
  return new Response(JSON.stringify({ok:true,source:'owner_manual',rows}));
 };
 render(<CandidateFacilities kind="equipment" access={access} scopeKey="fixture" token={token} fetchImpl={fetchImpl}/>);
 fireEvent.click(await screen.findByText('Edit observation'));
 fireEvent.change(screen.getByLabelText('Item / task'),{target:{value:'Main door'}});
 fireEvent.click(screen.getByText('Save correction'));
 expect(await screen.findByText('Main door')).toBeTruthy();
 expect(screen.getByText(/Superseded/)).toBeTruthy();
 expect(screen.getByText('Showing 1 of 1 observations')).toBeTruthy();
});
