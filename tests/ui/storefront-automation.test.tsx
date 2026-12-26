import React from 'react';
import {expect,test,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {StorefrontAvailability} from '../../src/components/intelligence/StorefrontAvailability';

test('availability requires opt-in and runs once per IST day while the view is active',async()=>{
 vi.useFakeTimers();
 vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
 const fetchImpl=vi.fn(async()=>({ok:true,json:async()=>({checkedAt:new Date().toISOString(),results:['/ta','/en','/hi','/api/menu'].map(path=>({path,status:200,available:true,elapsedMs:10,...(path==='/api/menu'?{menu:{state:'unavailable',reportedItems:null,reportedSyncAt:null}}:{})}))})} as Response));
 try{
  render(<StorefrontAvailability token={async()=>'fixture'} fetchImpl={fetchImpl} automation/>);
  expect(fetchImpl).not.toHaveBeenCalled();
  await act(async()=>{fireEvent.click(screen.getByRole('checkbox'));});
  expect(screen.getByText(/\/api\/menu · Available/)).toBeTruthy();
  expect(screen.getByText(/POS menu unavailable \(not zero items\)/)).toBeTruthy();
  await act(async()=>{await vi.advanceTimersByTimeAsync(180000);});
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  vi.setSystemTime(new Date('2026-01-02T00:00:00Z'));
  await act(async()=>{await vi.advanceTimersByTimeAsync(60000);});
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('checkbox'));
  vi.setSystemTime(new Date('2026-01-03T00:00:00Z'));
  await act(async()=>{await vi.advanceTimersByTimeAsync(60000);});
  expect(fetchImpl).toHaveBeenCalledTimes(2);
 }finally{cleanup();vi.useRealTimers();}
});

test('hidden views defer checks until visible and unmount cancels future work',async()=>{
 vi.useFakeTimers();
 vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
 const state=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');
 const fetchImpl=vi.fn(async()=>({ok:false} as Response));
 try{
  const view=render(<StorefrontAvailability token={async()=>'fixture'} fetchImpl={fetchImpl} automation/>);
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async()=>{await vi.advanceTimersByTimeAsync(60000);});
  expect(fetchImpl).not.toHaveBeenCalled();
  state.mockReturnValue('visible');
  await act(async()=>{document.dispatchEvent(new Event('visibilitychange'));});
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert').textContent).toBe('Check unavailable');
  view.unmount();
  vi.setSystemTime(new Date('2026-01-02T00:00:00Z'));
  await act(async()=>{await vi.advanceTimersByTimeAsync(60000);});
  expect(fetchImpl).toHaveBeenCalledTimes(1);
 }finally{cleanup();state.mockRestore();vi.useRealTimers();}
});


test('older HTTP-only response does not claim menu sync; a reported zero is distinguished from unavailable',async()=>{
 const token=async()=> 'fixture';
 let semantic=false;
 const fetchImpl=vi.fn(async()=>({ok:true,json:async()=>({checkedAt:new Date().toISOString(),results:['/ta','/en','/hi','/api/menu'].map(path=>({path,status:200,available:true,elapsedMs:10,...(semantic&&path==='/api/menu'?{menu:{state:'reported',reportedItems:0,reportedSyncAt:new Date().toISOString()}}:{})}))})} as Response));
 try{
  render(<StorefrontAvailability token={token} fetchImpl={fetchImpl}/>);
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Check storefront'}));});
  expect(screen.getByText('Menu status not verified')).toBeTruthy();
  semantic=true;
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Check storefront'}));});
  expect(screen.getByText(/Website reports 0 public item/)).toBeTruthy();
  expect(screen.getByText(/Not reconciled to current POS/)).toBeTruthy();
 }finally{cleanup();}
});
