import React from 'react';
import {afterEach,expect,test} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import {EnergyIntelligence} from '../../src/components/intelligence/EnergyIntelligence';
afterEach(cleanup);
const row={category:'Energy reading',title:'Boiler',zone:'Kitchen',kwh:20,recordedAt:'2025-05-01T00:00:00Z'};
test('separates zones, retains zero and flags falling observations in time order',()=>{
 render(<EnergyIntelligence rows={[row,{...row,zone:'Cafe'},{...row,kwh:0,recordedAt:'2025-05-02T00:00:00Z'}]}/>);
 expect(screen.getByText(/Kitchen · 0 kWh/)).toBeTruthy();
 expect(screen.getByText(/Cafe · 20 kWh/)).toBeTruthy();
 expect(screen.getAllByText(/Reading below previous/)).toHaveLength(1);
});
test('missing readings and inspections never produce energy totals',()=>{
 render(<EnergyIntelligence rows={[{...row,kwh:null},{...row,category:'Inspection'}]}/>);
 expect(screen.getByText(/Choose Energy reading/)).toBeTruthy();
 expect(screen.queryByRole('table')).toBeNull();
});
