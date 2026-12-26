import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import QRCode from 'qrcode';
import {CandidateReviewRequestEvidence,buildReviewQr} from '../../src/components/intelligence/CandidateReviewRequestEvidence';
import {growthWindows} from '../../src/services/growth-index-evidence.mjs';
import {expectedReviewUri,requestChannels,requestUnknown,evaluateReviewLink} from '../../src/services/review-request-evidence.mjs';
const props={token:async()=>'fixture',access:{ok:true,role:'OWNER' as const,aal:'aal2' as const},scopeKey:'fixture'};
const envelope=(link:Record<string,unknown>,requests:Record<string,unknown>)=>({ok:true,syncMode:'manual_import',window:growthWindows().current,link,requests});
test('missing link and request evidence remain unverified, no QR or auto-fetch',async()=>{
 const f=vi.fn(async()=>({ok:true,json:async()=>envelope(evaluateReviewLink(null),requestUnknown('missing'))} as Response));
 try{render(<CandidateReviewRequestEvidence {...props} fetchImpl={f}/>);expect(f).not.toHaveBeenCalled();await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check stored review link and requests'})));expect(screen.getByText(/QR unavailable until/)).toBeTruthy();expect(screen.getByText(/Request tracking unavailable/)).toBeTruthy();expect(screen.queryByRole('button',{name:'Generate local QR preview'})).toBeNull();}finally{cleanup();}
});
test('fresh exact link creates local QR only on click, no extra requests or implied tracking',async()=>{
 const f=vi.fn(async()=>({ok:true,json:async()=>envelope({state:'reported',reviewUri:expectedReviewUri,observedAt:new Date().toISOString()},requestUnknown('partial'))} as Response));
 const qr=vi.fn(async()=> 'data:image/svg+xml,fixture');
 try{render(<CandidateReviewRequestEvidence {...props} fetchImpl={f} qrImpl={qr}/>);await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check stored review link and requests'})));expect(qr).not.toHaveBeenCalled();await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Generate local QR preview'})));expect(qr).toHaveBeenCalledWith(expectedReviewUri);expect(screen.getByAltText('Google review QR preview for Paanagam')).toBeTruthy();expect(f).toHaveBeenCalledTimes(1);expect(screen.getByText(/Request tracking unavailable/)).toBeTruthy();}finally{cleanup();}
});
test('actual QR encoding uses exact provider URL, refuses other destinations',async()=>{
 const svg=await QRCode.toString(expectedReviewUri,{type:'svg',errorCorrectionLevel:'M',margin:4,width:320});
 expect(await buildReviewQr(expectedReviewUri)).toEqual('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg));await expect(buildReviewQr('https://example.com')).rejects.toThrow(/Unverified/);
});
test('reconciled recorded request channels displayed, inconsistent payload rejected',async()=>{
 const requests={state:'reported',observedAt:new Date().toISOString(),totalRequests:3,channels:requestChannels.map(channel=>({channel,requests:1,pending:0,delivered:1,failed:0,cancelled:0}))};
 const f=vi.fn(async()=>({ok:true,json:async()=>envelope(evaluateReviewLink(null),requests)} as Response));
 try{render(<CandidateReviewRequestEvidence {...props} fetchImpl={f}/>);await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check stored review link and requests'})));expect(screen.getByText(/Recorded requests: 3/)).toBeTruthy();expect(screen.getByRole('table')).toBeTruthy();requests.totalRequests=4;await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check stored review link and requests'})));expect(screen.getByText('Stored review request evidence could not be read.')).toBeTruthy();}finally{cleanup();}
});
