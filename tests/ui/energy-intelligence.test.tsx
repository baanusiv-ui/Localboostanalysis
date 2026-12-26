import { render, screen, cleanup } from '@testing-library/react';
import { describe, expect, it, afterEach } from 'vitest';
import { EnergyIntelligence } from '../../src/components/intelligence/EnergyIntelligence';

afterEach(cleanup);
describe('EnergyIntelligence', () => {
  it('shows guidance when no Energy reading observations exist', () => {
    render(<EnergyIntelligence rows={[]} />);
    expect(screen.getByText(/Choose Energy reading below/i)).toBeTruthy();
  });

  it('groups Energy reading rows by zone and item and warns when latest drops below prior', () => {
    render(
      <EnergyIntelligence
        rows={[
          {
            category: 'Energy reading',
            title: 'Main Meter',
            zone: 'Kitchen',
            kwh: 120,
            recordedAt: '2026-12-19T10:00:00.000Z',
          },
          {
            category: 'Energy reading',
            title: 'Main Meter',
            zone: 'Kitchen',
            kwh: 100,
            recordedAt: '2026-12-20T10:00:00.000Z',
          },
        ]}
      />
    );
    expect(screen.getByText(/Main Meter · Kitchen · 100 kWh/i)).toBeTruthy();
    expect(screen.getByText(/Reading below previous value/i)).toBeTruthy();
  });
});

it('shows only explicit same-counter consumption, no tariff or denominator inference',()=>{
 const m={version:1,meterReference:'MAIN-1',counterCycle:'CYCLE-1',observedAt:'2026-12-19T10:00:00.000Z'};
 const a={category:'Energy reading',title:'Main Meter',zone:'Kitchen',kwh:10,recordedAt:m.observedAt,meterObservation:m};
 const b={...a,kwh:12,meterObservation:{...m,observedAt:'2026-12-20T10:00:00.000Z'}};
 const v=render(<EnergyIntelligence rows={[a,b]}/>);
 try{expect(screen.getByText('Observed interval consumption: 2 kWh')).toBeTruthy();expect(screen.getByText(/no energy cost or per-hour/)).toBeTruthy();
 v.rerender(<EnergyIntelligence rows={[a,{...b,kwh:8}]}/>);
 expect(screen.getByText(/counter decreased/)).toBeTruthy();expect(screen.queryByText('Observed interval consumption: 2 kWh')).toBeNull();
 }finally{v.unmount();}
});
