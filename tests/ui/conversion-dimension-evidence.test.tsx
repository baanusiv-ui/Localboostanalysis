import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {ConversionDimensionEvidence} from '../../src/components/intelligence/ConversionDimensionEvidence';
const events={schemaVersion:2,provider:'googleanalytics4',accountId:'558347354',source:'windsor_ai_verified_read',syncMode:'manual_import',coverage:'returned_approved_rows_only',aggregation:'event_name_period_rows',documentId:'ga4-events:558347354:2026-12-14:2026-12-19',startDate:'2026-12-14',endDate:'2026-12-19',retrievedAt:'2026-12-21T08:30:00Z',rows:[{eventName:'view_menu',eventCount:2},{eventName:'page_view',eventCount:3}]};
const acq={...events,aggregation:'manual_source_medium_period_rows',documentId:events.documentId.replace('ga4-events','ga4-manual-acquisition'),rows:[{manualSource:'chatgpt.com',manualMedium:'(not set)',sessions:2}]};
test('missing WA and call mapping are distinguished from clicks, acquisition is not attributed conversions',async()=>{
 const f=vi.fn(async()=>({ok:true,json:async()=>({ok:true,events:{state:'reported',report:events},manualAcquisition:{state:'reported',report:acq}})} as Response));
 try{render(<ConversionDimensionEvidence token={async()=>'fixture'} fetchImpl={f}/>);
 expect(f).not.toHaveBeenCalled();await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Read stored event and acquisition reports'})));
 expect(screen.getByText(/WhatsApp click events: Not returned/)).toBeTruthy();expect(screen.getByText(/Call clicks: tracking mapping unverified/)).toBeTruthy();
 expect(screen.getByText('chatgpt.com')).toBeTruthy();expect(screen.getByText(/No source label alone proves GBP attribution/)).toBeTruthy();
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'menu'}});expect(screen.queryByText('page_view')).toBeNull();
 }finally{cleanup();}
});
test('recorded zero WhatsApp events and invalid acquisition are rendered separately',async()=>{
 const f=vi.fn(async()=>({ok:true,json:async()=>({ok:true,events:{state:'reported',report:{...events,rows:[{eventName:'whatsapp_click',eventCount:0}]}},manualAcquisition:{state:'invalid',report:null}})} as Response));
 try{render(<ConversionDimensionEvidence token={async()=>'fixture'} fetchImpl={f}/>);
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Read stored event and acquisition reports'})));
 expect(screen.getByText(/WhatsApp click events: 0/)).toBeTruthy();expect(screen.getByText('Invalid report; metrics withheld.')).toBeTruthy();
 }finally{cleanup();}
});
test('exact proposed campaign evidence distinguishes empty and recorded zero without implying GBP origin',async()=>{
 const gbp={...events,aggregation:'manual_gbp_campaign_period_rows',documentId:events.documentId.replace('ga4-events','ga4-gbp-campaign'),rows:[]};
 let rows:unknown[]=[];
 const f=vi.fn(async()=>({ok:true,json:async()=>({ok:true,events:{state:'missing',report:null},manualAcquisition:{state:'missing',report:null},gbpCampaign:{state:'reported',report:{...gbp,rows}}})} as Response));
 try{
 render(<ConversionDimensionEvidence token={async()=>'fixture'} fetchImpl={f}/>);
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Read stored event and acquisition reports'})));
 expect(screen.getByText(/Sessions matching google \/ organic \/ gbp_valayapatty: No matching rows returned/)).toBeTruthy();
 expect(screen.getByText(/It has not been applied/)).toBeTruthy();expect(screen.getByText(/Matching tags alone do not establish GBP origin/)).toBeTruthy();
 expect(screen.queryByRole('link')).toBeNull();
 rows=[{manualSource:'google',manualMedium:'organic',manualCampaign:'gbp_valayapatty',sessions:0}];
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Read stored event and acquisition reports'})));
 expect(screen.getByText('Sessions matching google / organic / gbp_valayapatty: 0')).toBeTruthy();
 }finally{cleanup();}
});
