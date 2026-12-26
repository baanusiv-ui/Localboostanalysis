import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {CandidateWhatsappReadiness} from '../../src/components/intelligence/CandidateWhatsappReadiness';
const props={token:async()=>'fixture',access:{ok:true,role:'OWNER' as const,aal:'aal2' as const},scopeKey:'test'};
test('explicit owner diagnostic checks only binding and does not imply delivery',async()=>{
 const fetchImpl=vi.fn(async()=>new Response(JSON.stringify({ok:true,state:'binding_verified',deliveryVerified:false})));
 try{
  render(<CandidateWhatsappReadiness {...props} fetchImpl={fetchImpl}/>);
  expect(fetchImpl).not.toHaveBeenCalled();
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check PBOS WhatsApp readiness'})));
  expect(screen.getByText('Configured outlet binding verified')).toBeTruthy();
  expect(screen.getByText(/Inbound delivery, conversation queue/)).toBeTruthy();
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(fetchImpl).toHaveBeenCalledWith('/api/candidate/whatsapp-readiness',expect.objectContaining({cache:'no-store'}));
 }finally{cleanup();}
});
test('no probe without AAL2, false delivery claim rejected, disabled shown explicitly',async()=>{
 let body={ok:true,state:'binding_verified',deliveryVerified:true};
 const fetchImpl=vi.fn(async()=>new Response(JSON.stringify(body)));
 try{
  const v=render(<CandidateWhatsappReadiness {...props} access={{...props.access,aal:'aal1'}} fetchImpl={fetchImpl}/>);
  expect(screen.queryByRole('button')).toBeNull();expect(fetchImpl).not.toHaveBeenCalled();
  v.rerender(<CandidateWhatsappReadiness {...props} fetchImpl={fetchImpl}/>);
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check PBOS WhatsApp readiness'})));
  expect(screen.getByText('Readiness unavailable')).toBeTruthy();
  body={ok:true,state:'disabled',deliveryVerified:false};
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check PBOS WhatsApp readiness'})));
  expect(screen.getByText('Independent receiver disabled')).toBeTruthy();
 }finally{cleanup();}
});
