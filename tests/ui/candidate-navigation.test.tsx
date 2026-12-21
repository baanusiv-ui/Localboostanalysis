import React from 'react';
import {afterEach,expect,test,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {CandidateNavigation} from '../../src/components/CandidateNavigation';
afterEach(cleanup);
test('all retained modules and settings are available with active module indication',()=>{
 const onNavigate=vi.fn();vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
 render(<CandidateNavigation section="Sales Intelligence" onNavigate={onNavigate}/>);
 const nav=within(screen.getByRole('navigation',{name:'Intelligence modules'}));
 expect(nav.getAllByRole('button').filter(b=>b.textContent?.trim()).length).toBe(21);
 expect(nav.getByRole('button',{name:'Sales Intelligence'}).getAttribute('aria-current')).toBe('page');
 expect(nav.queryByRole('button',{name:'Inventory'})).toBeNull();
 for(const name of ['Food Costing & Menu Engineering','CCTV & SmartConnect', 'Equipment Intelligence','Staff & Housekeeping','Compliance & Inspections','Website Management','Customers & Loyalty','Automation Centre']){fireEvent.click(nav.getByRole('button',{name}));expect(onNavigate).toHaveBeenCalledWith(name);}
 fireEvent.click(nav.getByRole('button',{name:'Settings & Connections'}));
 expect(onNavigate).toHaveBeenCalledWith('Settings & Connections');
 vi.restoreAllMocks();
});
test('mobile shortcuts and More toggle route to retained modules',()=>{
 const onNavigate=vi.fn();vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
 render(<CandidateNavigation section="Executive Dashboard" onNavigate={onNavigate}/>);
 const quick=within(screen.getByRole('navigation',{name:'Quick navigation'}));
 expect(quick.getByRole('button',{name:'Home'}).getAttribute('aria-current')).toBe('page');
 fireEvent.click(quick.getByRole('button',{name:'More'}));
 expect(quick.getByRole('button',{name:'More'}).getAttribute('aria-expanded')).toBe('true');
 fireEvent.click(quick.getByRole('button',{name:'Advisor'}));
 expect(onNavigate).toHaveBeenCalledWith('AI Advisor');
 expect(quick.getByRole('button',{name:'More'}).getAttribute('aria-expanded')).toBe('false');
 vi.restoreAllMocks();
});

test('module search filters retained destinations and navigates on one exact match',()=>{
 const onNavigate=vi.fn();vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
 render(<CandidateNavigation section="Executive Dashboard" onNavigate={onNavigate}/>);
 const field=screen.getByRole('searchbox',{name:'Search PBOS modules'});
 const nav=within(screen.getByRole('navigation',{name:'Intelligence modules'}));
 fireEvent.change(field,{target:{value:'Sales Intelligence'}});
 expect(nav.getByRole('button',{name:'Sales Intelligence'})).toBeTruthy();
 expect(nav.queryByRole('button',{name:'Executive Dashboard'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Find'}));
 expect(onNavigate).toHaveBeenCalledWith('Sales Intelligence');
 expect((field as HTMLInputElement).value).toBe('');
 fireEvent.change(field,{target:{value:'inventory'}});
 expect(nav.getByText(/No matching modules/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Clear'}));
 expect(nav.getByRole('button',{name:'Executive Dashboard'})).toBeTruthy();
 vi.restoreAllMocks();
});
