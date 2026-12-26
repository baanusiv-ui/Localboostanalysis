import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {CandidateCitationEvidence} from '../../src/components/intelligence/CandidateCitationEvidence';
import {summarizeCitations} from '../../src/services/citation-evidence.mjs';
const props={token:async()=>'fixture',access:{ok:true,role:'OWNER' as const,aal:'aal2' as const},scopeKey:'fixture'};
test('unknown directory evidence is not a missing listing and no automatic fetch',async()=>{
 const f=vi.fn(async()=>({ok:true,json:async()=>({ok:true,syncMode:'manual_import',rows:summarizeCitations([])})} as Response));
 try{render(<CandidateCitationEvidence {...props} fetchImpl={f}/>);expect(f).not.toHaveBeenCalled();await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check stored citations'})));
 expect(screen.getByText(/0 of 3 directories have fresh stored observations/)).toBeTruthy();expect(screen.getAllByText('Not verified')).toHaveLength(4);expect(screen.getByText('Apple Maps')).toBeTruthy();expect(screen.getByText('Justdial')).toBeTruthy();
 }finally{cleanup();}
});
test('server report with inconsistent comparison rejected',async()=>{
 const rows=summarizeCitations([]);rows[1].comparison.name='match';
 const f=vi.fn(async()=>({ok:true,json:async()=>({ok:true,syncMode:'manual_import',rows})} as Response));
 try{render(<CandidateCitationEvidence {...props} fetchImpl={f}/>);await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check stored citations'})));expect(screen.getByText('Stored citation evidence could not be read.')).toBeTruthy();}finally{cleanup();}
});
test('fresh observations show actual fields, text differences and reference time',async()=>{
 const common={schemaVersion:1,syncMode:'manual_import',observedAt:new Date().toISOString(),name:'Fixture café',address:'Fixture Road',phone:'078717 97171'};
 const rows=summarizeCitations([{...common,documentId:'citation:gbp:10795263805288867929',provider:'google_business_profile',source:'windsor_ai_verified_read',locationId:'locations/10795263805288867929',reference:'https://maps.google.com/maps?cid=15321916603633909935'},{...common,documentId:'citation:justdial',provider:'justdial',source:'manual_listing_observation',reference:'https://www.justdial.com/fixture',name:'Alternate fixture café',phone:'+91 78717 97171'}]);
 const f=vi.fn(async()=>({ok:true,json:async()=>({ok:true,syncMode:'manual_import',rows})} as Response));
 try{render(<CandidateCitationEvidence {...props} fetchImpl={f}/>);await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Check stored citations'})));expect(screen.getByText(/1 of 3 directories/)).toBeTruthy();expect(screen.getByText('Text differs — review')).toBeTruthy();expect(screen.getAllByText('Match')).toHaveLength(2);expect(screen.getByText('https://www.justdial.com/fixture')).toBeTruthy();}finally{cleanup();}
});
