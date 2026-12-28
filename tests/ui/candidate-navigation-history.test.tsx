import {rangeFixture,missingFixture} from '../fixtures/candidate-range';
import React from 'react';
import {afterEach,expect,test,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {RetainedSections} from '../../src/components/RetainedSections';

afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();window.history.replaceState(null,'',window.location.pathname);});
test('deep link, browser history and cross-module drill-down preserve costing draft in one scope',async()=>{
 window.history.replaceState(null,'','?pbos=food-costing&view=lab');
 vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
 vi.stubGlobal('fetch',vi.fn(async(url:unknown)=>({ok:true,json:async()=>String(url).includes('/range?')?rangeFixture(url,missingFixture):String(url).includes('day=')?missingFixture(String(url).split('day=')[1]):{ok:true,rows:[]}} as Response)));
 const token=async()=> 'fixture';
 const access={ok:true,role:'OWNER',aal:'aal2'};
 render(<RetainedSections token={token} access={access} scopeKey="fixture"/>);
 expect(screen.getByText('New Menu Lab — unsaved concept')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Unit Economics'}));
 expect(window.location.search).toBe('?pbos=food-costing&view=economics');
 fireEvent.change(screen.getByLabelText('Menu item'),{target:{value:'Tea draft'}});
 const nav=within(screen.getByRole('navigation',{name:'Intelligence modules'}));
 fireEvent.click(nav.getByRole('button',{name:'Business Intelligence'}));
 expect(window.location.search).toBe('?pbos=business');
 expect(screen.queryByRole('button',{name:'Save costing plan file'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Open Food Costing'}));
 expect((screen.getByLabelText('Menu item') as HTMLInputElement).value).toBe('Tea draft');
 act(()=>{window.history.replaceState(null,'','?pbos=food-costing&view=lab');window.dispatchEvent(new PopStateEvent('popstate'));});
 expect(screen.getByText('New Menu Lab — unsaved concept')).toBeTruthy();
 await waitFor(()=>expect(screen.getByText('No economics evidence in the fetched windows.')).toBeTruthy());
});

test('Business workspace preserves explicit period and shares one scoped POS request across tabs',async()=>{
 window.history.replaceState(null,'','?pbos=business&period=30d');
 const calls:string[]=[];
 const fixture=vi.fn(async(url:unknown,init?:RequestInit)=>{
  if(String(url).includes('/range?')){
   calls.push(String(url));expect(init?.signal).toBeDefined();
   return {ok:true,json:async()=>rangeFixture(url,day=>({ok:true,day,authoritative:false,state:'candidate',revision:2,publishedAt:new Date().toISOString(),snapshot:{totals:{bills:2,netRevenuePaise:8000,grossCollectedPaise:8000}}}))} as Response;
  }
  return {ok:true,json:async()=>({ok:true,rows:[]})} as Response;
 });
 vi.stubGlobal('fetch',fixture);
 const token=async()=> 'private-fixture';
 const access={ok:true,role:'OWNER',aal:'aal2'};
 const {rerender}=render(<RetainedSections token={token} access={access} scopeKey="scope1"/>);
 const csv=await screen.findByRole('link',{name:'Download current period daily CSV'});
 const original=csv.getAttribute('href');
 expect(calls).toHaveLength(1);
 const tabs=within(screen.getByRole('navigation',{name:'Business Intelligence tabs'}));
 fireEvent.click(screen.getByRole('button',{name:/Revenue growth/}));
 expect(window.location.search).toBe('?pbos=sales&period=30d');
 expect(screen.getByRole('radio',{name:'30 Days'}).getAttribute('aria-checked')).toBe('true');
 expect(screen.getByRole('link',{name:'Download current period daily CSV'}).getAttribute('href')).toBe(original);
 expect(calls).toHaveLength(1);
 fireEvent.click(screen.getByRole('radio',{name:'Yesterday'}));
 await waitFor(()=>expect(calls).toHaveLength(2));
 expect(window.location.search).toBe('?pbos=sales&period=yesterday');
 await screen.findByRole('link',{name:'Download current period daily CSV'});
 act(()=>{window.history.replaceState(null,'','?pbos=business&period=30d');window.dispatchEvent(new PopStateEvent('popstate'));});
 expect(screen.getByRole('radio',{name:'30 Days'}).getAttribute('aria-checked')).toBe('true');
 await screen.findByRole('link',{name:'Download current period daily CSV'});
 expect(calls).toHaveLength(3);
 fireEvent.click(tabs.getByRole('button',{name:'Competitor Intelligence'}));
 expect(window.location.search).toBe('?pbos=competitors&period=30d');
 expect(screen.queryByRole('link',{name:'Download current period daily CSV'})).toBeNull();

 fireEvent.click(tabs.getByRole('button',{name:'Business Intelligence'}));
 await screen.findByRole('link',{name:'Download current period daily CSV'});
 expect(calls).toHaveLength(4);
 rerender(<RetainedSections token={token} access={access} scopeKey="scope2"/>);
 expect(screen.queryByRole('link',{name:'Download current period daily CSV'})).toBeNull();
 await screen.findByRole('link',{name:'Download current period daily CSV'});
 expect(calls).toHaveLength(5);
 rerender(<RetainedSections token={token} access={{...access,aal:'aal1'}} scopeKey="scope2"/>);
 expect(screen.queryByRole('link',{name:'Download current period daily CSV'})).toBeNull();
});

test('AI Advisor deep link is distinct from Executive Dashboard and does not auto-read',()=>{
 window.history.replaceState(null,'','?pbos=advisor');
 const f=vi.fn();vi.stubGlobal('fetch',f);
 render(<RetainedSections token={async()=>'fixture'} access={{ok:true,role:'OWNER',aal:'aal2'}} scopeKey="fixture"/>);
 expect(screen.getByRole('region',{name:'Evidence-first owner advisor'})).toBeTruthy();
 expect(screen.getByText('Owner action review')).toBeTruthy();
 expect(f).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Competitor Intelligence'}));
 expect(window.location.search).toBe('?pbos=competitors');
});

test('Reports and Automation retained routes show distinct evidence without background fetch',()=>{
 window.history.replaceState(null,'','?pbos=reports');
 const f=vi.fn();vi.stubGlobal('fetch',f);
 render(<RetainedSections token={async()=>'fixture'} access={{ok:true,role:'OWNER',aal:'aal2'}} scopeKey="fixture"/>);
 expect(screen.getByRole('region',{name:'Reports and alerts workspace'})).toBeTruthy();
 const tabs=within(screen.getByRole('navigation',{name:'Automation & Reports tabs'}));
 fireEvent.click(tabs.getByRole('button',{name:'Automation Centre'}));
 expect(window.location.search).toBe('?pbos=automation');
 expect(screen.getByRole('region',{name:'Automation evidence'})).toBeTruthy();
 expect(screen.queryByRole('region',{name:'Reports and alerts workspace'})).toBeNull();expect(f).not.toHaveBeenCalled();
});

test('private camera tab reads only approved counts and cancels on exit',async()=>{
 window.history.replaceState(null,'','?pbos=smartconnect');
 const fetcher=vi.fn(()=>new Promise<Response>(()=>{}));
 vi.stubGlobal('fetch',fetcher);
 render(<RetainedSections token={async()=>'fixture'} access={{ok:true,role:'OWNER',aal:'aal2'}} scopeKey="fixture"/>);
 expect(screen.getByRole('region',{name:'CCTV & SmartConnect'})).toBeTruthy();
 expect(fetcher).not.toHaveBeenCalled();
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Hourly occupancy'})));
 expect(fetcher).toHaveBeenCalledWith('/api/candidate/approved-evidence/footfall',expect.objectContaining({credentials:'omit'}));
 const signal=(fetcher.mock.calls[0] as unknown as [string,RequestInit])[1].signal;
 fireEvent.click(screen.getByRole('button',{name:'AI Advisor'}));
 expect(signal?.aborted).toBe(true);
});

test('administration deep links restore the selected view on popstate',async()=>{
 window.history.replaceState(null,'','?pbos=settings&view=security');
 vi.stubGlobal('fetch',vi.fn(async()=>new Response('{}',{status:503})));
 render(<RetainedSections token={async()=>'fixture'} access={{ok:true,role:'OWNER',aal:'aal2'}} scopeKey="fixture"/>);
 const tabs=within(screen.getByRole('navigation',{name:'Administration views'}));
 expect(tabs.getByText('Security').getAttribute('aria-pressed')).toBe('true');
 fireEvent.click(tabs.getByText('Preferences'));
 expect(window.location.search).toBe('?pbos=settings&view=preferences');
 await act(async()=>{window.history.replaceState(null,'','?pbos=settings&view=backup');window.dispatchEvent(new PopStateEvent('popstate'));});
 expect(tabs.getByText('Backup & access history').getAttribute('aria-pressed')).toBe('true');
});

test('website campaign remains a separate owner-only handoff without embedding or session parameters',()=>{
 window.history.replaceState(null,'','?pbos=website');
 const token=async()=>'fixture';
 const view=render(<RetainedSections token={token} access={{ok:true,role:'OWNER',aal:'aal2'}} scopeKey="website"/>);
 const link=screen.getByRole('link',{name:/Open Web V2 campaign/});
 expect(link.getAttribute('href')).toBe('https://96degree.co.in/admin?conversation=');
 expect(link.getAttribute('rel')).toBe('noopener noreferrer');
 expect(document.querySelector('iframe')).toBeNull();
 view.rerender(<RetainedSections token={token} access={{ok:true,role:'OWNER',aal:'aal1'}} scopeKey="website"/>);
 expect(screen.queryByRole('link',{name:/Open Web V2 campaign/})).toBeNull();
});
