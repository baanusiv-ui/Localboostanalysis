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
