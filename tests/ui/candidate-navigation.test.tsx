import React from 'react';
import {afterEach,expect,test,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {CandidateNavigation} from '../../src/components/CandidateNavigation';
import {NAV_GROUPS,CANDIDATE_SECTIONS,readCandidateRoute,candidateRouteQuery,searchCandidateRoutes,FOOD_COSTING} from '../../src/lib/candidateNavigation';
afterEach(cleanup);
test('all retained modules and settings are available with active module indication',()=>{
 const onNavigate=vi.fn();vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
 render(<CandidateNavigation section="Sales Intelligence" onNavigate={onNavigate}/>);
 const nav=within(screen.getByRole('navigation',{name:'Intelligence modules'}));
 for(const group of NAV_GROUPS){const toggle=nav.getByRole('button',{name:group.label+' group'});if(toggle.getAttribute('aria-expanded')==='false')fireEvent.click(toggle);}
 expect(nav.getAllByRole('button').filter(b=>b.classList.contains('candidate-module-link')).length).toBe(CANDIDATE_SECTIONS.length);
 expect(nav.getByRole('button',{name:'Sales Intelligence'}).getAttribute('aria-current')).toBe('page');
 expect(nav.queryByRole('button',{name:'Inventory'})).toBeNull();
 for(const name of ['Food Costing & Menu Engineering','CCTV & SmartConnect','Equipment Intelligence','Staff & Housekeeping','Compliance & Inspections','Website Management','Customers & Loyalty','Automation Centre']){fireEvent.click(nav.getByRole('button',{name}));expect(onNavigate).toHaveBeenCalledWith(name);}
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

test('search finds registered aliases and exact costing views without exposing pending modules',()=>{
 const onNavigate=vi.fn();vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
 render(<CandidateNavigation section="Executive Dashboard" onNavigate={onNavigate}/>);
 const field=screen.getByRole('searchbox',{name:'Search PBOS modules'});
 fireEvent.change(field,{target:{value:'FSSAI'}});
 fireEvent.click(screen.getByRole('button',{name:'Find'}));
 expect(onNavigate).toHaveBeenLastCalledWith('Compliance & Inspections');
 fireEvent.change(field,{target:{value:'BOM'}});
 fireEvent.click(screen.getByRole('button',{name:'Find'}));
 expect(onNavigate).toHaveBeenLastCalledWith(FOOD_COSTING,'engineering');
 fireEvent.change(field,{target:{value:'New Menu Lab'}});
 fireEvent.click(screen.getByRole('button',{name:'Find'}));
 expect(onNavigate).toHaveBeenLastCalledWith(FOOD_COSTING,'lab');
 vi.restoreAllMocks();
});
test('every active section is grouped exactly once and deep links reject unregistered values',()=>{
 const grouped=NAV_GROUPS.flatMap(g=>g.entries.map(e=>e.section));
 expect(new Set(grouped).size).toBe(grouped.length);
 expect([...grouped].sort()).toEqual([...CANDIDATE_SECTIONS].sort());
 for(const section of CANDIDATE_SECTIONS){
  const route=readCandidateRoute(candidateRouteQuery({section}));
  expect(route.section).toBe(section);
 }
 expect(readCandidateRoute('?pbos=food-costing&view=lab')).toEqual({section:FOOD_COSTING,view:'lab'});
 expect(readCandidateRoute('?pbos=food-costing&view=unknown')).toEqual({section:FOOD_COSTING,view:'economics'});
 expect(readCandidateRoute('?pbos=unknown')).toEqual({section:'Executive Dashboard'});
 expect(readCandidateRoute('?pbos=sales&pbos=settings')).toEqual({section:'Executive Dashboard'});
 expect(candidateRouteQuery(readCandidateRoute('?pbos=sales&access_token=secret&view=lab'))).toBe('?pbos=sales');
 expect(searchCandidateRoutes('inventory')).toEqual([]);
});
