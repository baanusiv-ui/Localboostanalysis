import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {SearchDimensionEvidence} from '../../src/components/intelligence/SearchDimensionEvidence';
const report={schemaVersion:2,provider:'searchconsole',accountId:'sc-domain:96degree.co.in',source:'windsor_ai_verified_read',syncMode:'manual_import',coverage:'returned_rows_only',aggregation:'query_page_period_rows',documentId:'gsc-query-page:96degree.co.in:2026-12-14:2026-12-19',startDate:'2026-12-14',endDate:'2026-12-19',retrievedAt:'2026-12-21T08:30:00Z',rows:[{query:'fixture café',page:'https://96degree.co.in/en/menu',clicks:0,impressions:20,position:12},{query:'small sample',page:'https://96degree.co.in/en/menu',clicks:0,impressions:1,position:12}]};
test('keyword filter and review threshold distinguish small samples and preserve provenance',async()=>{
 const f=vi.fn(async()=>({ok:true,json:async()=>({ok:true,queryPage:{state:'reported',report}})} as Response));
 try{render(<SearchDimensionEvidence kind="queryPage" token={async()=>'fixture'} fetchImpl={f}/>);
 expect(f).not.toHaveBeenCalled();await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Read stored keyword evidence'})));
 expect(screen.getByText('small sample')).toBeTruthy();expect(screen.getByText('Review page')).toBeTruthy();
 fireEvent.click(screen.getByRole('checkbox'));expect(screen.queryByText('small sample')).toBeNull();
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'missing'}});expect(screen.getByText('No matching returned rows.')).toBeTruthy();
 }finally{cleanup();}
});
test('missing AI report is not zero or citation evidence',async()=>{
 const f=vi.fn(async()=>({ok:true,json:async()=>({ok:true,googleAiPage:{state:'missing',report:null}})} as Response));
 try{render(<SearchDimensionEvidence kind="googleAiPage" token={async()=>'fixture'} fetchImpl={f}/>);
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Read stored Google AI evidence'})));
 expect(screen.getByText('Not imported; metrics unavailable, not zero.')).toBeTruthy();
 }finally{cleanup();}
});
