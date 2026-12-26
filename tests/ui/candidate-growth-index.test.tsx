import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {CandidateGrowthIndex} from '../../src/components/intelligence/CandidateGrowthIndex';
import {growthWindows,summarizeGrowthIndex} from '../../src/services/growth-index-evidence.mjs';
test('growth overview shows comparable component and withheld index with owning source drilldown',async()=>{
 const data={ok:true,source:'Windsor.ai',syncMode:'manual_import',...growthWindows(),...summarizeGrowthIndex({search:{state:'reported',current:12,previous:10},reviews:{state:'blocked'}})};
 const f=vi.fn(async()=>({ok:true,json:async()=>data} as Response)),nav=vi.fn();
 try{render(<CandidateGrowthIndex access={{ok:true,role:'OWNER',aal:'aal2'}} token={async()=>'fixture'} scopeKey="fixture" onNavigate={nav} fetchImpl={f}/>);
 expect(f).not.toHaveBeenCalled();
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Compare stored growth evidence'})));
 expect(screen.getByText(/Comparable pillars: 1 of 5/)).toBeTruthy();expect(screen.getByText('20.0%')).toBeTruthy();
 expect(screen.getByText('M5 review evidence incomplete')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Search Intelligence'}));expect(nav).toHaveBeenCalledWith('Search Intelligence');
 fireEvent.change(screen.getByLabelText('Current period end date (IST)'),{target:{value:''}});expect(screen.queryByText('20.0%')).toBeNull();
 }finally{cleanup();}
});
test('inconsistent score withheld by independent client recomputation',async()=>{
 const data={ok:true,source:'Windsor.ai',syncMode:'manual_import',...growthWindows(),...summarizeGrowthIndex({}),index:100};
 const f=vi.fn(async()=>({ok:true,json:async()=>data} as Response));
 try{render(<CandidateGrowthIndex access={{ok:true,role:'OWNER',aal:'aal2'}} token={async()=>'fixture'} scopeKey="fixture" onNavigate={()=>{}} fetchImpl={f}/>);
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Compare stored growth evidence'})));expect(screen.getByText('Growth evidence could not be read.')).toBeTruthy();
 }finally{cleanup();}
});
