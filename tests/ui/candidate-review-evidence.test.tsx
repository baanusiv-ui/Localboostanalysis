import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {CandidateReviewEvidence} from '../../src/components/intelligence/CandidateReviewEvidence';
import {growthWindows} from '../../src/services/growth-index-evidence.mjs';
import {unknownReview,compareReviews} from '../../src/services/review-cohort-evidence.mjs';
const props={token:async()=>'fixture',access:{ok:true,role:'OWNER' as const,aal:'aal2' as const},scopeKey:'fixture'};
const envelope=(current:ReturnType<typeof unknownReview>|Record<string,unknown>,previous:ReturnType<typeof unknownReview>|Record<string,unknown>)=>({ok:true,source:'Google Business Profile via Windsor.ai',syncMode:'manual_import',windows:growthWindows(),current,previous,...compareReviews(current,previous)});
test('manual read shows partial coverage, withholds counts, no automatic fetch',async()=>{
 const f=vi.fn(async()=>({ok:true,json:async()=>envelope(unknownReview('partial'),unknownReview('missing'))} as Response));
 try{render(<CandidateReviewEvidence {...props} fetchImpl={f}/>);expect(f).not.toHaveBeenCalled();await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Compare stored review evidence'})));expect(screen.getByText('Coverage or original creation not verified')).toBeTruthy();expect(screen.getByText(/New-review change: Not verified/)).toBeTruthy();expect(screen.queryByText(/New verified reviews:/)).toBeNull();}finally{cleanup();}
});
test('verified cohorts show reconciled distributions and no first reply claim when unavailable',async()=>{
 const current={state:'reported',observedAt:new Date().toISOString(),newReviews:2,repliedAsOf:1,ratingCounts:[0,0,0,1,1],responseRate:50,averageRating:4.5,medianFirstReplyMinutes:null};
 const previous={...current,newReviews:1,repliedAsOf:1,ratingCounts:[0,0,0,0,1],responseRate:100,averageRating:5,medianFirstReplyMinutes:60};
 const f=vi.fn(async()=>({ok:true,json:async()=>envelope(current,previous)} as Response));
 try{render(<CandidateReviewEvidence {...props} fetchImpl={f}/>);await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Compare stored review evidence'})));expect(screen.getByText(/Growth rate: 100.0%/)).toBeTruthy();expect(screen.getByText(/Response coverage: 50.0%/)).toBeTruthy();expect(screen.getByText('Median first reply delay: Not verified')).toBeTruthy();expect(screen.getByText('Median first reply delay: 60 minutes')).toBeTruthy();}finally{cleanup();}
});
