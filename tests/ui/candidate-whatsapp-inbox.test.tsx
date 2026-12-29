import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {CandidateWhatsappInbox,validInboxSample} from '../../src/components/intelligence/CandidateWhatsappInbox';
const props={token:async()=>'fixture',access:{ok:true,role:'OWNER' as const,aal:'aal2' as const},scopeKey:'test'};
const sample={ok:true,state:'sample_available',source:'PBOS_SIGNED_INBOX_LEDGER',scope:'latest_event_sample',sampledEvents:2,statusEvents:1,excluded:0,sendEnabled:false,consentVerified:false,
 conversations:[{key:'a'.repeat(64),contact:'Contact ••••1234',lastReceivedAt:'2026-12-28T01:00:00Z',sampleMessages:1,marketingConsent:'not_verified',messages:[{eventId:'b'.repeat(64),receivedAt:'2026-12-28T01:00:00Z',type:'text',preview:'Enquiry',evidenceDigest:'c'.repeat(64),review:{state:'draft_only',intent:'enquiry',requiresHuman:true,replyTamil:'வணக்கம்',replyEnglish:'Thank you for contacting us.'}}]}]};
test('owner explicitly loads scoped evidence, never exposes a send control',async()=>{
 const fetchImpl=vi.fn(async()=>new Response(JSON.stringify(sample)));
 try{
  render(<CandidateWhatsappInbox {...props} fetchImpl={fetchImpl}/>);
  expect(fetchImpl).not.toHaveBeenCalled();
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check latest inbox'})));
  expect(screen.getByText(/Contact ••••1234/)).toBeTruthy();
  expect(screen.getByText(/Consent not verified/)).toBeTruthy();
  expect(screen.getByText(/Bilingual reply draft/)).toBeTruthy();
  expect(screen.getByText('Thank you for contacting us.')).toBeTruthy();
  expect(screen.queryByRole('button',{name:/send|reply/i})).toBeNull();
  expect(fetchImpl).toHaveBeenCalledWith('/api/candidate/whatsapp-inbox',expect.objectContaining({cache:'no-store'}));
 }finally{cleanup();}
});
test('reject unverified data and suppress reader for weak sessions',()=>{
 const fetchImpl=vi.fn(async()=>new Response('{}'));
 try{
  render(<CandidateWhatsappInbox {...props} access={{...props.access,aal:'aal1'}} fetchImpl={fetchImpl}/>);
  expect(screen.queryByRole('button')).toBeNull();expect(fetchImpl).not.toHaveBeenCalled();
  expect(validInboxSample({...sample,sendEnabled:true})).toBe(false);
  expect(validInboxSample({...sample,conversations:[{...sample.conversations[0],messages:[{...sample.conversations[0].messages[0],review:{state:'approved_sent',requiresHuman:false}}]}]})).toBe(false);
  expect(validInboxSample({...sample,conversations:[{...sample.conversations[0],contact:'919876543210'}]})).toBe(false);
 }finally{cleanup();}
});

test('separately gated review records the exact evidence only and reloads the durable audit without sending',async()=>{
 const recorded={...sample,reviewEnabled:true,conversations:[{...sample.conversations[0],messages:[{...sample.conversations[0].messages[0],audit:{state:'recorded',recordedAt:'2026-12-28T01:03:00Z'}}]}]};
 let saved=false;
 const fetchImpl=vi.fn(async(url:string,options?:RequestInit)=>{
  if(url.endsWith('/review')){
   expect(options?.method).toBe('POST');expect(JSON.parse(String(options?.body))).toEqual({eventId:'b'.repeat(64),evidenceDigest:'c'.repeat(64),decision:'draft_reviewed'});
   saved=true;return new Response(JSON.stringify({ok:true,state:'recorded',sendEnabled:false,consentVerified:false,recordedAt:'2026-12-28T01:03:00Z'}),{status:201});
  }
  return new Response(JSON.stringify(saved?recorded:{...sample,reviewEnabled:true}));
 });
 try{
  render(<CandidateWhatsappInbox {...props} fetchImpl={fetchImpl as typeof fetch}/>);
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check latest inbox'})));
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Record reviewed (no send)'})));
  expect(screen.getByText(/Owner review recorded/)).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Record reviewed (no send)'})).toBeNull();
  expect(fetchImpl.mock.calls.filter(([url])=>url.endsWith('/review')).length).toBe(1);
 }finally{cleanup();}
});
test('scope change cancels a pending review and clears private inbox data',async()=>{
 let signal:AbortSignal|null|undefined;
 const fetchImpl:typeof fetch=async(_,opts)=>{
  if(opts?.method==='POST'){
   signal=opts.signal;
   return new Promise<Response>((_,reject)=>signal?.addEventListener('abort',()=>reject(Error('cancelled'))));
  }
  return new Response(JSON.stringify({...sample,reviewEnabled:true}));
 };
 try{
  const view=render(<CandidateWhatsappInbox {...props} fetchImpl={fetchImpl}/>);
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check latest inbox'})));
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Record reviewed (no send)'})));
  expect(signal?.aborted).toBe(false);
  view.rerender(<CandidateWhatsappInbox {...props} scopeKey="different" fetchImpl={fetchImpl}/>);
  expect(signal?.aborted).toBe(true);
  expect(screen.queryByText(/Contact ••••1234/)).toBeNull();
  expect(screen.getByText('Inbox not verified')).toBeTruthy();
 }finally{cleanup();}
});

test('a reviewed reply requires preview and explicit approval and sends no recipient override',async()=>{
 const c=sample.conversations[0],m=c.messages[0];
 let sent=false;
 const fetchImpl=vi.fn(async(url:RequestInfo|URL,options?:RequestInit)=>{
  if(String(url).endsWith('/reply')){
   expect(JSON.parse(String(options?.body))).toEqual({eventId:m.eventId,evidenceDigest:m.evidenceDigest,text:'Hello'});
   sent=true;
   return Response.json({ok:true,state:'accepted'});
  }
  return Response.json({...sample,reviewEnabled:true,conversations:[{...c,messages:[{...m,
   audit:{state:'recorded',recordedAt:m.receivedAt},replyState:sent?'accepted':'available'}]}]});
 });
 try{
  render(<CandidateWhatsappInbox {...props} fetchImpl={fetchImpl}/>);
  await act(async()=>fireEvent.click(screen.getByText('Check latest inbox')));
  fireEvent.change(screen.getByLabelText(/Service reply/),{target:{value:'Hello'}});
  fireEvent.click(screen.getByText('Review reply'));
  expect(sent).toBe(false);
  await act(async()=>fireEvent.click(screen.getByText('Approve and send')));
  expect(sent).toBe(true);
  expect(screen.getByText(/Meta accepted your reply/)).toBeTruthy();
  expect(screen.queryByText('Approve and send')).toBeNull();
 }finally{cleanup();}
});
