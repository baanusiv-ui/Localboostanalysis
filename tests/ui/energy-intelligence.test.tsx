import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EnergyIntelligence } from '../../src/components/intelligence/EnergyIntelligence';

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
