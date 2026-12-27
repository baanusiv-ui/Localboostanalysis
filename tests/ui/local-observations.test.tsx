import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {LocalObservations} from '../../src/components/intelligence/LocalObservations';
import {localSummary} from '../../src/services/local-observations.mjs';

test('competitor evidence requires identified observations and rejects inconsistent gaps',async()=>{
 const observedAt='2025-01-01T01:00:00.000Z';
 const point={kind:'google_maps',observedAt,query:'tea',competitor:'Example',latE5:1100000,lngE5:7800000,language:'ta',device:'mobile',depth:10,rank:6,competitorRank:4};
 const report=localSummary({schemaVersion:1,source:'reviewed_manual_observation',organizationId:'paanagam',outletId:'branch_valayapatty',reviewedAt:observedAt,
  rows:[point,{...point,locationId:'locations/10795263805288867929',competitorPlaceId:'fixture',evidenceRef:'review1'}]});
 const f=vi.fn(async()=>({ok:true,json:async()=>({ok:true,state:'reported',report})}));
 vi.stubGlobal('fetch',f);
 try{
  render(<LocalObservations comparison token={async()=>'fixture'}/>);
  expect(f).not.toHaveBeenCalled();
  const button=screen.getByRole('button',{name:'Compare Maps observations'});
  await act(async()=>fireEvent.click(button));
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByText('Outlet trails by 2')).toBeTruthy();
  report.maps[1].rankGap=1;
  await act(async()=>fireEvent.click(button));
  expect(screen.getByRole('alert')).toBeTruthy();
 }finally{cleanup();vi.unstubAllGlobals();}
});
