import React from 'react';
import {expect,test,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {StorefrontAvailability} from '../../src/components/intelligence/StorefrontAvailability';

test('availability requires opt-in and runs once per IST day while the view is active',async()=>{
 vi.useFakeTimers();
 vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
 const fetchImpl=vi.fn(async()=>({ok:true,json:async()=>({checkedAt:new Date().toISOString(),results:['/ta','/en','/hi','/api/menu'].map(path=>({path,status:200,available:true,elapsedMs:10}))})} as Response));
 try{
  render(<StorefrontAvailability token={async()=>'fixture'} fetchImpl={fetchImpl} automation/>);
  expect(fetchImpl).not.toHaveBeenCalled();
  await act(async()=>{fireEvent.click(screen.getByRole('checkbox'));});
  expect(screen.getByText(/\/api\/menu · Available/)).toBeTruthy();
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
