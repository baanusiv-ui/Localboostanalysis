import React from 'react';
import {afterEach,expect,test,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {CandidateIntelligenceCoverage,type CoverageSection} from '../../src/components/intelligence/CandidateIntelligenceCoverage';
import {sections} from '../../src/services/section-names.mjs';
afterEach(cleanup);
const owner={ok:true,role:'OWNER',aal:'aal2'};
const token=async()=> 'token';
const reply=(rows:unknown[])=>({ok:true,json:async()=>({rows})} as Response);
const covered:CoverageSection[]=['AI Advisor','Reports & Alerts','Growth Overview','Search Intelligence','Local Intelligence','Social & Content Intelligence','Conversion Intelligence','Reputation & Sentiment','Settings & Connections'];
test.each(covered)('%s reads only its existing scoped source coverage',async section=>{
  const source=sections[section][0];
  const fetchImpl=vi.fn(async()=>reply([{collection:source,records:7,latest:'2026-12-20T00:00:00Z'}]));
  render(<CandidateIntelligenceCoverage section={section} token={token} access={owner} scopeKey="outlet:1" fetchImpl={fetchImpl}/>);
  await waitFor(()=>expect(screen.getByText('7')).toBeTruthy());
  expect(fetchImpl).toHaveBeenCalledWith('/api/candidate/intelligence?section='+encodeURIComponent(section),expect.objectContaining({headers:{Authorization:'Bearer token'}}));
  expect(screen.getAllByText('Not available').length).toBeGreaterThanOrEqual(3);
});
test('unverified owner does not request records',()=>{
  const fetchImpl=vi.fn(async()=>reply([]));
  render(<CandidateIntelligenceCoverage section="AI Advisor" token={token} access={{ok:true,role:'OWNER',aal:'aal1'}} scopeKey="outlet:1" fetchImpl={fetchImpl}/>);
  expect(screen.getByText(/requires verified owner sign-in/)).toBeTruthy();
  expect(fetchImpl).not.toHaveBeenCalled();
});
test('scope change hides old data immediately and rejects an unexpected source',async()=>{
  const fetchImpl=vi.fn<typeof fetch>().mockResolvedValueOnce(reply([{collection:'pbosGrowthRecommendations',records:7,latest:null}])).mockResolvedValueOnce(reply([{collection:'pbosReviews',records:9,latest:null}]));
  const {rerender}=render(<CandidateIntelligenceCoverage section="AI Advisor" token={token} access={owner} scopeKey="outlet:1" fetchImpl={fetchImpl}/>);
  await waitFor(()=>expect(screen.getByText('7')).toBeTruthy());
  rerender(<CandidateIntelligenceCoverage section="AI Advisor" token={token} access={owner} scopeKey="outlet:2" fetchImpl={fetchImpl}/>);
  expect(screen.queryByText('7')).toBeNull();
  await waitFor(()=>expect(screen.getByText('Could not verify access or read this section.')).toBeTruthy());
  expect(screen.queryByText('9')).toBeNull();
});
test('missing sources are not zero, refresh is available, and settings navigation works',async()=>{
  const fetchImpl=vi.fn<typeof fetch>().mockResolvedValue(reply([]));
  const onNavigate=vi.fn();
  render(<CandidateIntelligenceCoverage section="Reports & Alerts" token={token} access={owner} scopeKey="outlet:1" fetchImpl={fetchImpl} onNavigate={onNavigate}/>);
  await waitFor(()=>expect(screen.getByText('No source records available for this section.')).toBeTruthy());
  expect(screen.getAllByText('Not reported')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button',{name:'Settings & Connections'}));
  expect(onNavigate).toHaveBeenCalledWith('Settings & Connections');
  fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
  await waitFor(()=>expect(fetchImpl).toHaveBeenCalledTimes(2));
});
