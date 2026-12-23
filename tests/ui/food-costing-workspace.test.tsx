import React from 'react';
import {afterEach,expect,test,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {FoodCostingWorkspace} from '../../src/components/business/FoodCostingWorkspace';
afterEach(cleanup);
const owner={ok:true,role:'OWNER',aal:'aal2'};
const token=async()=> 'fixture';
test('owner-only costing, no source request without verified MFA',()=>{const fetchImpl=vi.fn();render(<FoodCostingWorkspace access={{...owner,aal:'aal1'}} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);expect(screen.getByText('Food Costing requires verified owner MFA.')).toBeTruthy();expect(fetchImpl).not.toHaveBeenCalled();});
test('standalone food costing loads existing exchange and uses the retained worksheet',async()=>{
 const fetchImpl=vi.fn(async(url:unknown)=>({ok:true,json:async()=>({ok:true,day:String(url).split('day=')[1],state:'missing'})} as Response));
 render(<FoodCostingWorkspace access={owner} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);
 await waitFor(()=>expect(screen.getByText('No economics evidence in the fetched windows.')).toBeTruthy());
 expect(screen.getByRole('button',{name:'Save costing plan file'})).toBeTruthy();
 fireEvent.click(screen.getByText('Ingredient batch-cost worksheet (manual)'));
 fireEvent.change(screen.getByLabelText('Ingredient 1'),{target:{value:'Tea powder'}});
 fireEvent.change(screen.getByLabelText('Recipe batch quantity'),{target:{value:'10'}});
 fireEvent.change(screen.getByLabelText('Purchase quantity'),{target:{value:'1000'}});
 fireEvent.change(screen.getByLabelText('Purchase cost (₹)'),{target:{value:'400'}});
 fireEvent.click(screen.getByRole('button',{name:'Copy batch total to scenario item 1'}));
 expect((screen.getByLabelText('Ingredient cost per batch (₹)') as HTMLInputElement).value).toBe('4.00');
});

test('controlled costing subviews preserve local draft and skip reads while inactive',async()=>{
 const fetchImpl=vi.fn(async(url:unknown)=>({ok:true,json:async()=>({ok:true,day:String(url).split('day=')[1],state:'missing'})} as Response));
 const onViewChange=vi.fn();
 const props={access:owner,token,scopeKey:'fixture',fetchImpl,onViewChange};
 const {rerender}=render(<FoodCostingWorkspace {...props} view="economics"/>);
 await waitFor(()=>expect(screen.getByText('No economics evidence in the fetched windows.')).toBeTruthy());
 fireEvent.change(screen.getByLabelText('Menu item'),{target:{value:'Tea plan'}});
 fireEvent.click(screen.getByRole('button',{name:'New Menu Lab'}));
 expect(onViewChange).toHaveBeenCalledWith('lab');
 rerender(<FoodCostingWorkspace {...props} view="lab"/>);
 expect(screen.getByText('New Menu Lab — unsaved concept')).toBeTruthy();
 rerender(<FoodCostingWorkspace {...props} view="economics" active={false}/>);
 expect((screen.getByLabelText('Menu item') as HTMLInputElement).value).toBe('Tea plan');
 const calls=fetchImpl.mock.calls.length;
 fireEvent.click(screen.getByRole('button',{name:'Refresh POS evidence'}));
 expect(fetchImpl.mock.calls.length).toBe(calls);
 rerender(<FoodCostingWorkspace {...props} view="economics" active/>);
 expect((screen.getByLabelText('Menu item') as HTMLInputElement).value).toBe('Tea plan');
});

test('visible costing workspace refreshes POS evidence and preserves worksheet edits',async()=>{
 vi.useFakeTimers();
 const fetchImpl=vi.fn(async(url:unknown)=>({ok:true,json:async()=>({ok:true,day:String(url).split('day=')[1],state:'missing'})} as Response));
 try{
  await act(async()=>{render(<FoodCostingWorkspace access={owner} token={token} scopeKey="fixture" fetchImpl={fetchImpl}/>);});
  const count=fetchImpl.mock.calls.length;
  expect(count).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText('Ingredient 1'),{target:{value:'Tea'}});
  await act(async()=>{await vi.advanceTimersByTimeAsync(900000);});
  expect(fetchImpl.mock.calls.length).toBe(2*count);
  expect((screen.getByLabelText('Ingredient 1') as HTMLInputElement).value).toBe('Tea');
 }finally{vi.useRealTimers();}
});

test('inactive or revoked workspace cancels automatic refresh without changing hook order',async()=>{
 vi.useFakeTimers();
 const fetchImpl=vi.fn(async(url:unknown)=>({ok:true,json:async()=>({ok:true,day:String(url).split('day=')[1],state:'missing'})} as Response));
 const props={access:owner,token,scopeKey:'fixture',fetchImpl};
 try{
  const view=render(<FoodCostingWorkspace {...props}/>);
  await act(async()=>{});
  const count=fetchImpl.mock.calls.length;
  expect(count).toBeGreaterThan(0);
  await act(async()=>{view.rerender(<FoodCostingWorkspace {...props} active={false}/>);});
  await act(async()=>{await vi.advanceTimersByTimeAsync(900000);});
  expect(fetchImpl.mock.calls.length).toBe(count);
  await act(async()=>{view.rerender(<FoodCostingWorkspace {...props} access={{...owner,aal:'aal1'}}/>);});
  await act(async()=>{await vi.advanceTimersByTimeAsync(900000);});
  expect(screen.getByText('Food Costing requires verified owner MFA.')).toBeTruthy();
  expect(fetchImpl.mock.calls.length).toBe(count);
 }finally{vi.useRealTimers();}
});
