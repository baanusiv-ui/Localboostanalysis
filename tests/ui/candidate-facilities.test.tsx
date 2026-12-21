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
