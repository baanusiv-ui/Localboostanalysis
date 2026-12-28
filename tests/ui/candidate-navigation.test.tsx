import React from 'react';
import {afterEach,expect,test,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {CandidateNavigation,CandidateWorkspaceTabs} from '../../src/components/CandidateNavigation';
import {NAV_GROUPS,CANDIDATE_SECTIONS,readCandidateRoute,candidateRouteQuery,searchCandidateRoutes,FOOD_COSTING} from '../../src/lib/candidateNavigation';
afterEach(cleanup);
test('exactly nine workspaces, unique tabs and active workspace indication',()=>{
 const onNavigate=vi.fn();vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
 render(<><CandidateNavigation section="Sales Intelligence" onNavigate={onNavigate}/><CandidateWorkspaceTabs section="Sales Intelligence" onNavigate={onNavigate}/></>);
 const nav=within(screen.getByRole('navigation',{name:'Intelligence modules'}));
 expect(NAV_GROUPS).toHaveLength(9);
 expect(nav.getAllByRole('button').filter(b=>b.classList.contains('candidate-module-link'))).toHaveLength(9);
 expect(nav.getByRole('button',{name:'Business Intelligence'}).getAttribute('aria-current')).toBe('page');
 const tabs=within(screen.getByRole('navigation',{name:'Business Intelligence tabs'}));
 expect(tabs.getByRole('button',{name:'Sales Intelligence'}).getAttribute('aria-current')).toBe('page');
 expect(tabs.getAllByRole('button')).toHaveLength(3);
 expect(NAV_GROUPS.find(g=>g.id==='growth')?.entries.some(e=>e.id==='growth')).toBe(true);
 fireEvent.click(nav.getByRole('button',{name:'Administration'}));expect(onNavigate).toHaveBeenCalledWith('Settings & Connections');
 expect(nav.queryByRole('button',{name:'Inventory'})).toBeNull();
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

test('business deep links retain only an allowlisted period, not tokens or unrelated routes',()=>{
 expect(readCandidateRoute('?pbos=sales&period=30d')).toEqual({section:'Sales Intelligence',period:'30d'});
 expect(candidateRouteQuery(readCandidateRoute('?pbos=business&period=yesterday&token=secret'))).toBe('?pbos=business&period=yesterday');
 expect(readCandidateRoute('?pbos=sales&period=90d')).toEqual({section:'Sales Intelligence'});
 expect(readCandidateRoute('?pbos=settings&period=7d')).toEqual({section:'Settings & Connections'});
 expect(readCandidateRoute('?pbos=sales&period=7d&period=30d')).toEqual({section:'Executive Dashboard'});
});

test('every workspace is searchable and every snapshot has a single owner',()=>{
 const ids=new Set<string>(),snapshots=new Set<string>();
 for(const group of NAV_GROUPS){
  expect(searchCandidateRoutes(group.label)[0].section).toBe(group.entries[0].section);
  for(const item of group.entries){
   expect(ids.has(item.id)).toBe(false);
   ids.add(item.id);
   for(const key of Object.keys(item.snapshots??{})){
    expect(snapshots.has(key)).toBe(false);
    snapshots.add(key);
   }
  }
 }
 expect(snapshots.size).toBe(19);
 for(const section of ['Executive Dashboard','Business Intelligence',FOOD_COSTING]){
  const parsed=readCandidateRoute(candidateRouteQuery({section,period:'yesterday'}));
  expect(parsed.period).toBe('yesterday');
  expect(parsed.section).toBe(section);
 }
});
