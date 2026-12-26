import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,test,expect,vi} from 'vitest';
import {CandidateReviewReport} from '../../src/components/executive/CandidateReviewReport';
import {CandidateReportsWorkspace,CandidateAutomationEvidence} from '../../src/components/executive/CandidateReportsWorkspace';
import {growthWindows} from '../../src/services/growth-index-evidence.mjs';
import {unknownReview,compareReviews} from '../../src/services/review-cohort-evidence.mjs';
const props={token:async()=>'fixture-secret',access:{ok:true,role:'OWNER',aal:'aal2'},scopeKey:'one',onNavigate:vi.fn()};
afterEach(cleanup);
test('weekly report export uses the M5 exact cohort parser and preserves missing metrics',async()=>{
 const c={state:'reported',observedAt:new Date().toISOString(),newReviews:2,repliedAsOf:1,ratingCounts:[0,0,0,1,1],responseRate:50,averageRating:4.5,medianFirstReplyMinutes:null},p=unknownReview('partial');
 const report={ok:true,source:'Google Business Profile via Windsor.ai',syncMode:'manual_import',windows:growthWindows(),current:c,previous:p,...compareReviews(c,p)};
 const f=vi.fn(async()=>({ok:true,json:async()=>report} as Response));
 render(<CandidateReviewReport {...props} fetchImpl={f}/>);expect(f).not.toHaveBeenCalled();
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Run weekly review report'})));
 const csv=decodeURIComponent(screen.getByRole('link',{name:'Download review evidence CSV'}).getAttribute('href')!);
 expect(csv).toContain(',2,1,50,4.5,');expect(csv).toContain(',partial,,,,,,');expect(csv).not.toContain('fixture-secret');
 expect(screen.getByText(/Growth: Unavailable/)).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Review report end (IST)'),{target:{value:''}});expect(screen.queryByRole('link')).toBeNull();
});
test('invalid response blocks export and offers explicit retry',async()=>{
 const f=vi.fn(async()=>({ok:true,json:async()=>({ok:true})} as Response));
 render(<CandidateReviewReport {...props} fetchImpl={f}/>);
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Run weekly review report'})));
 expect(screen.getByRole('alert').textContent).toContain('Review report unavailable');expect(screen.queryByRole('link')).toBeNull();
 expect((screen.getByRole('button',{name:'Run weekly review report'}) as HTMLButtonElement).disabled).toBe(false);
});
test('reports and automation tabs distinguish source lookup from absent scheduler/history',()=>{
 const nav=vi.fn();const f=vi.fn();vi.stubGlobal('fetch',f);
 try{
 render(<CandidateReportsWorkspace {...props} onNavigate={nav}/>);expect(screen.getByText('Monthly AI brand visibility')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Alert sources'}));expect(screen.getByText(/Persistent unified alert queue/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'AI Advisor'}));expect(nav).toHaveBeenCalledWith('AI Advisor');cleanup();
 render(<CandidateAutomationEvidence access={props.access} onNavigate={nav}/>);
 fireEvent.click(screen.getByRole('button',{name:'Schedules'}));expect(screen.getByText(/No always-on execution/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Run history'}));expect(screen.getByText(/unavailable, not zero/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Recovery'}));expect(screen.getByText(/no destructive or automatic retries/)).toBeTruthy();
 expect(f).not.toHaveBeenCalled();
 }finally{vi.unstubAllGlobals();}
});
