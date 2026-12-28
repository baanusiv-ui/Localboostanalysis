import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {CandidateWhatsappInbox,validInboxSample} from '../../src/components/intelligence/CandidateWhatsappInbox';
const props={token:async()=>'fixture',access:{ok:true,role:'OWNER' as const,aal:'aal2' as const},scopeKey:'test'};
const sample={ok:true,state:'sample_available',source:'PBOS_SIGNED_INBOX_LEDGER',scope:'latest_event_sample',sampledEvents:2,statusEvents:1,excluded:0,sendEnabled:false,consentVerified:false,
 conversations:[{key:'a'.repeat(64),contact:'Contact ••••1234',lastReceivedAt:'2026-12-28T01:00:00Z',sampleMessages:1,marketingConsent:'not_verified',messages:[{eventId:'b'.repeat(64),receivedAt:'2026-12-28T01:00:00Z',type:'text',preview:'Enquiry',review:{state:'draft_only',intent:'enquiry',requiresHuman:true,replyTamil:'வணக்கம்',replyEnglish:'Thank you for contacting us.'}}]}]};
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
