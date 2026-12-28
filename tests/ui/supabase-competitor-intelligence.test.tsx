import React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { SupabaseCompetitorIntelligence } from '../../src/components/competitor/SupabaseCompetitorIntelligence';
afterEach(cleanup);
const owner = {ok:true,role:'OWNER',aal:'aal2'};
const token = async () => 'token';
const response = (rows: unknown[]) => ({ok:true,json:async()=>({rows})} as Response);
test('candidate competitor coverage uses only scoped metadata, not invented competitor facts',async()=>{
  const fetchImpl=vi.fn(async()=>response([{collection:'pbosCompetitorSnapshots',records:7,latest:'2026-12-20T00:00:00Z'}]));
  render(<SupabaseCompetitorIntelligence token={token} access={owner} scopeKey="outlet:1" fetchImpl={fetchImpl}/>);
  await waitFor(()=>expect(screen.getByText('7')).toBeTruthy());
  expect(screen.getByText('Verified competitor count')).toBeTruthy();
  expect(screen.getByText(/Source records are not unique competitors/)).toBeTruthy();
  expect(fetchImpl).toHaveBeenCalledWith('/api/candidate/intelligence?section=Competitor%20Intelligence',expect.objectContaining({headers:{Authorization:'Bearer token'}}));
});
test('unverified owner is denied without reading a source',()=>{
  const fetchImpl=vi.fn(async()=>response([]));
  render(<SupabaseCompetitorIntelligence token={token} access={{ok:true,role:'OWNER',aal:'aal1'}} scopeKey="outlet:1" fetchImpl={fetchImpl}/>);
  expect(screen.getByText(/requires verified owner sign-in/)).toBeTruthy();
  expect(fetchImpl).not.toHaveBeenCalled();
});
test('wrong source is rejected and scope changes immediately hide previous data',async()=>{
  const fetchImpl=vi.fn<typeof fetch>().mockResolvedValueOnce(response([{collection:'pbosCompetitorSnapshots',records:7,latest:null}])).mockResolvedValueOnce(response([{collection:'pbosReviews',records:9,latest:null}]));
  const {rerender}=render(<SupabaseCompetitorIntelligence token={token} access={owner} scopeKey="outlet:1" fetchImpl={fetchImpl}/>);
  await waitFor(()=>expect(screen.getByText('7')).toBeTruthy());
  rerender(<SupabaseCompetitorIntelligence token={token} access={owner} scopeKey="outlet:2" fetchImpl={fetchImpl}/>);
  expect(screen.queryByText('7')).toBeNull();
  await waitFor(()=>expect(screen.getByText('Competitor source unavailable')).toBeTruthy());
  expect(screen.queryByText('9')).toBeNull();
});
