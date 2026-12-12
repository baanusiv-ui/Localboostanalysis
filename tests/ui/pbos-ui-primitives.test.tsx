import { afterEach, describe, expect, test, vi } from 'vitest';
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SubTabNav, type SubTabNavItem } from '../../src/components/ui/SubTabNav';
import {
  KpiCard,
  StateBlock,
  ResponsiveDataList,
  Switch,
  SettingsGroup,
  SettingsRow,
  DateRangeControl,
  FormField,
} from '../../src/components/ui/primitives';
import { ConnectionStatusBadge } from '../../src/components/ConnectionStatusBadge';

afterEach(cleanup);

const tab = (id: string, label = id): SubTabNavItem => ({ id, label, description: `${label} desc` });
const three = [tab('a', 'Alpha'), tab('b', 'Beta'), tab('c', 'Gamma')];
const eight = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'].map((x) => tab(x, `View ${x}`));

describe('SubTabNav', () => {
  test('renders nothing for a single view', () => {
    const { container } = render(<SubTabNav tabs={[tab('a')]} activeId="a" onSelect={() => {}} ariaLabel="x" />);
    expect(container.firstChild).toBeNull();
  });

  test('<=4 views: segmented control with selected state and roving arrow keys', () => {
    const onSelect = vi.fn();
    render(<SubTabNav tabs={three} activeId="b" onSelect={onSelect} ariaLabel="Section" />);
    const list = screen.getByRole('tablist', { name: 'Section' });
    expect(list.getAttribute('data-subtab-nav')).toBe('segmented');
    const tabs = within(list).getAllByRole('tab');
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    expect(tabs.every((t) => (t as HTMLElement).className.includes('min-h-[44px]'))).toBe(true);
    fireEvent.keyDown(tabs[1], { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenLastCalledWith('c');
    fireEvent.keyDown(tabs[1], { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenLastCalledWith('a');
    fireEvent.keyDown(tabs[0], { key: 'End' });
    expect(onSelect).toHaveBeenLastCalledWith('c');
    fireEvent.click(tabs[2]);
    expect(onSelect).toHaveBeenLastCalledWith('c');
  });

  test('>4 views: every view stays reachable through the sheet; search, select, Escape', () => {
    const onSelect = vi.fn();
    render(<SubTabNav tabs={eight} activeId="one" onSelect={onSelect} ariaLabel="Settings" groups={[{ label: 'First', ids: ['one', 'two'] }]} />);
    const trigger = document.querySelector('[data-subtab-nav="sheet-trigger"]') as HTMLButtonElement;
    expect(trigger.textContent).toContain('View one');
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Settings' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.body.style.overflow).toBe('hidden');
    // grouped: explicit group + "More" for the remainder, all 8 reachable
    expect(within(dialog).getByText('First')).toBeTruthy();
    expect(within(dialog).getByText('More')).toBeTruthy();
    expect(within(dialog).getAllByRole('button', { name: /View / })).toHaveLength(8);
    // search
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'seven' } });
    expect(within(dialog).getAllByRole('button', { name: /View / })).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: /View seven/ }));
    expect(onSelect).toHaveBeenCalledWith('seven');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.style.overflow).not.toBe('hidden');
    // Escape closes
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('desktop underline bar still lists every view', () => {
    render(<SubTabNav tabs={eight} activeId="two" onSelect={() => {}} ariaLabel="Settings" />);
    const bar = screen.getByRole('tablist', { name: 'Settings' });
    expect(within(bar).getAllByRole('tab')).toHaveLength(8);
  });

  test('controlled usage keeps selected tab in sync', () => {
    function Host() {
      const [id, setId] = useState('a');
      return <SubTabNav tabs={three} activeId={id} onSelect={setId} ariaLabel="Host" />;
    }
    render(<Host />);
    fireEvent.click(screen.getByRole('tab', { name: 'Gamma' }));
    expect(screen.getByRole('tab', { name: 'Gamma' }).getAttribute('aria-selected')).toBe('true');
  });
});

describe('dashboard primitives', () => {
  test('KpiCard never shows unavailable data as zero', () => {
    render(
      <>
        <KpiCard label="Missing" value={null} />
        <KpiCard label="Zero" value={0} />
      </>
    );
    expect(screen.getByText('Not available')).toBeTruthy();
    expect(screen.getByText('0')).toBeTruthy();
  });

  test('KpiCard trend exposes direction to screen readers', () => {
    render(<KpiCard label="Orders" value={12} trend={{ direction: 'down', label: '4%', goodWhen: 'up' }} />);
    expect(screen.getByText(/Down:/)).toBeTruthy();
  });

  test('StateBlock: loading is a busy status; error is an alert with retry', () => {
    const retry = vi.fn();
    const { rerender } = render(<StateBlock kind="loading" />);
    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true');
    rerender(<StateBlock kind="error" message="Boom" onRetry={retry} />);
    expect(screen.getByRole('alert').textContent).toContain('Boom');
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(retry).toHaveBeenCalledTimes(1);
    rerender(<StateBlock kind="unavailable" />);
    expect(screen.getByRole('status').getAttribute('data-state')).toBe('unavailable');
  });

  test('DateRangeControl is a radiogroup with 44px targets on phones', () => {
    const onChange = vi.fn();
    render(<DateRangeControl value="7d" onChange={onChange} options={[{ id: '7d', label: '7 days' }, { id: '30d', label: '30 days' }]} />);
    const radios = screen.getAllByRole('radio');
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
    fireEvent.click(radios[1]);
    expect(onChange).toHaveBeenCalledWith('30d');
  });
});

describe('forms and tables', () => {
  test('FormField wires label, hint and error accessibly', () => {
    render(
      <FormField label="Phone" error="Enter a valid number">
        {(a) => <input {...a} />}
      </FormField>
    );
    const input = screen.getByLabelText('Phone');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Enter a valid number');
  });

  test('Switch exposes role=switch and toggles', () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="Auto reply" />);
    const sw = screen.getByRole('switch', { name: 'Auto reply' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  test('ResponsiveDataList renders cards (phones) and a real table (desktop) from the same rows', () => {
    const rows = [{ id: 1, name: 'Filter coffee', qty: 4 }, { id: 2, name: 'Falooda', qty: 9 }];
    render(
      <ResponsiveDataList
        ariaLabel="Items"
        rows={rows}
        getKey={(r) => String(r.id)}
        columns={[
          { key: 'n', header: 'Item', primary: true, render: (r) => r.name },
          { key: 'q', header: 'Qty', render: (r) => r.qty, align: 'right' },
        ]}
      />
    );
    expect(document.querySelector('[data-responsive-view="cards"]')!.querySelectorAll('li')).toHaveLength(2);
    expect(document.querySelector('table')!.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.getAllByText('Falooda').length).toBe(2);
  });

  test('ResponsiveDataList shows an empty state instead of an empty table', () => {
    render(<ResponsiveDataList ariaLabel="Items" rows={[]} getKey={() => 'x'} columns={[{ key: 'n', header: 'Item', render: () => null }]} />);
    expect(document.querySelector('table')).toBeNull();
    expect(screen.getByRole('status').getAttribute('data-state')).toBe('empty');
  });
});

describe('settings rows', () => {
  test('shows status, account info and verified time; never invents a timestamp', () => {
    const open = vi.fn();
    render(
      <SettingsGroup title="Connections">
        <SettingsRow title="Google Business Profile" subtitle="Paanagam · loc-1" status={<ConnectionStatusBadge canonicalState="CONNECTED_VERIFIED" />} verifiedAt="11 Dec 2026" onClick={open} />
        <SettingsRow title="Instagram" status={<ConnectionStatusBadge canonicalState="NOT_CONFIGURED" />} />
      </SettingsGroup>
    );
    expect(screen.getByText('Connected — synchronized')).toBeTruthy();
    expect(screen.getByText('Not configured')).toBeTruthy();
    expect(screen.getAllByText(/Last verified/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Google Business Profile/ }));
    expect(open).toHaveBeenCalled();
  });
});

describe('ResponsiveTableContainer phone cards', () => {
  test('labels cells from column headers and skips tables that opt out', async () => {
    const { ResponsiveTableContainer } = await import('../../src/components/ResponsiveTableContainer');
    render(
      <ResponsiveTableContainer>
        <table id="t1">
          <thead><tr><th>Item</th><th>Qty</th></tr></thead>
          <tbody><tr><td>Filter coffee</td><td>4</td></tr><tr><td colSpan={2}>No more rows</td></tr></tbody>
        </table>
        <table id="t2" data-no-cards>
          <thead><tr><th>A</th></tr></thead>
          <tbody><tr><td>x</td></tr></tbody>
        </table>
      </ResponsiveTableContainer>
    );
    const t1 = document.getElementById('t1')!;
    expect(t1.getAttribute('data-stacked')).toBe('true');
    const cells = t1.querySelectorAll('tbody tr:first-child td');
    expect([...cells].map((c) => c.getAttribute('data-label'))).toEqual(['Item', 'Qty']);
    expect(document.getElementById('t2')!.hasAttribute('data-stacked')).toBe(false);
  });
});
