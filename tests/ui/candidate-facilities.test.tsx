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
