import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {PosCustomerReceiptCoverage} from '../../src/components/intelligence/PosCustomerReceiptCoverage';
const props={token:async()=>'fixture',access:{ok:true,role:'OWNER' as const,aal:'aal2' as const},scopeKey:'test'};
test('POS purchase receipt evidence clearly distinguishes known receipt consent and not marketing consent',async()=>{
 const fetchImpl=vi.fn(async()=>new Response(JSON.stringify({ok:true,source:'pos_pbos_exchange.customer_receipt_coverage_daily',requestedDay:null,marketingConsentVerified:false,summary:{businessDay:'2026-12-28',revision:2,grossVerifiedBills:5,receiptConsentedBills:2,unidentifiedBills:3,distinctConsentedContacts:1}})));
 try{
  render(<PosCustomerReceiptCoverage {...props} fetchImpl={fetchImpl}/>);
  expect(fetchImpl).not.toHaveBeenCalled();
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check POS receipt coverage'})));
  expect(screen.getByText('Unidentified bills')).toBeTruthy();
  expect(screen.getByText('Distinct known receipt contacts')).toBeTruthy();
  expect(screen.getByText(/not total customers, visits, marketing consent/)).toBeTruthy();
 }finally{cleanup();}
});

test('identifies an absent receipt contract after an explicit check',async()=>{
 try{
  render(<PosCustomerReceiptCoverage {...props} fetchImpl={async()=>Response.json({ok:false,state:'contract_missing'},{status:503})}/>);
  fireEvent.click(screen.getByRole('button',{name:'Check POS receipt coverage'}));
  expect(await screen.findByText('POS receipt coverage feed is not installed.')).toBeTruthy();
 }finally{cleanup();}
});
