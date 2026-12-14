import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GrowthPropertySettings } from '../../src/components/growth/GrowthPropertySettings';
import * as api from '../../src/lib/api';
import { readFileSync } from 'node:fs';
import {
  NAV_SECTIONS,
  INTELLIGENCE_SIDEBAR_ITEMS,
  MOBILE_PRIMARY_SECTIONS,
  MOBILE_BOTTOM_TABS,
  NAV_GROUPS,
} from '../../src/config/navigation';
import { ROUTE_REGISTRY } from '../../src/config/routeRegistry';

describe('Intelligence & Growth 12-Section UI Acceptance', () => {
  it('exposes exactly the 12 approved Intelligence & Growth navigation sections', () => {
    expect(NAV_SECTIONS.map((s) => s.label)).toEqual([
      'Executive Dashboard',
      'Business Intelligence',
      'Sales Intelligence',
      'Website Management',
      'Customers & Loyalty',
      'Marketing Intelligence',
      'Competitor Intelligence',
      'AI Business Advisor',
      'Digital Growth Intelligence',
      'Automation Centre',
      'Reports & Alerts',
      'Settings & Connections',
    ]);
    expect(INTELLIGENCE_SIDEBAR_ITEMS).toHaveLength(12);
    expect(MOBILE_PRIMARY_SECTIONS.length).toBeGreaterThan(0);
    expect(MOBILE_BOTTOM_TABS.map((t) => t.label)).toEqual(['Home', 'Growth', 'AI']);
    expect(NAV_GROUPS.map((g) => g.label)).toEqual(['My Business', 'Growth', 'AI & Management', 'Settings']);
    expect(NAV_SECTIONS.every((s) => NAV_GROUPS.some((g) => g.id === s.group))).toBe(true);
    for (const tab of MOBILE_BOTTOM_TABS) {
      expect(NAV_SECTIONS.some((s) => s.id === tab.preferredSection && s.group === tab.group)).toBe(true);
    }
  });

  it('preserves the accessible More dialog trigger in the mobile navigation', () => {
    const source = readFileSync('src/App.tsx', 'utf8');
    const start = source.indexOf('data-bottom-nav');
    const end = source.indexOf('</nav>', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const mobileNav = source.slice(start, end);
    expect(mobileNav).toContain('aria-label="More: open full menu"');
    expect(mobileNav).toContain('aria-haspopup="dialog"');
    expect(mobileNav).toContain('aria-expanded={mobileMenuOpen}');
  });

  it('excludes POS, billing, orders, finance, inventory, and WhatsApp from active navigation', () => {
    const activeIds = new Set(NAV_SECTIONS.map((s) => s.id));
    for (const excluded of [
      'billing',
      'orders',
      'finance',
      'inventory_purchases',
      'recipes_sop',
      'staff_operations',
      'facilities_utilities',
      'whatsapp_communications',
    ]) {
      expect(activeIds.has(excluded as never)).toBe(false);
    }
  });

  it('registers all 12-section routes in ROUTE_REGISTRY', () => {
    for (const section of NAV_SECTIONS) {
      for (const sub of section.subTabs) {
        const key = `${section.id}:${sub.id}`;
        expect(ROUTE_REGISTRY[key]).toBeDefined();
      }
    }
  });
});

import { resolveNavigationTarget } from '../../src/config/routeRegistry';
import {
  canAccessPbosSection,
  normalizePbosRole,
  DEFAULT_PBOS_OUTLET_ID,
} from '../../src/lib/pbos-rbac';

describe('Intelligence & Growth Functional, RBAC & Isolation Acceptance', () => {
  it('resolves direct routes for all 12 approved sections', () => {
    for (const section of NAV_SECTIONS) {
      const target = resolveNavigationTarget(section.id, section.defaultSubTab);
      expect(target.section).toBe(section.id);
      expect(target.subTab).toBe(section.defaultSubTab);
    }
  });

  it('enforces owner RBAC and denies customer access to internal intelligence sections', () => {
    expect(normalizePbosRole('owner')).toBe('owner');
    expect(normalizePbosRole('unknown_role')).toBe('customer');
    for (const section of NAV_SECTIONS) {
      expect(canAccessPbosSection('owner', section.id)).toBe(true);
      expect(canAccessPbosSection('customer', section.id)).toBe(false);
    }
  });

  it('pins default outlet isolation to valayapatty-main', () => {
    expect(DEFAULT_PBOS_OUTLET_ID).toBe('valayapatty-main');
  });
});

it('loads, retries and saves Growth properties without submitting authorization flags', async () => {
  const config = {
    publicWebsiteUrl: 'https://example.org',
    searchConsoleSiteUrl: 'sc-domain:example.org',
    bingSiteUrl: '',
    googleSearchConsoleConnected: true,
  };
  const request = vi.spyOn(api, 'apiRequest').mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce({ config }).mockResolvedValueOnce({ config: { ...config, bingSiteUrl: 'https://example.org' } });
  const view = render(<GrowthPropertySettings canManage />);
  try {
    expect(screen.getByRole('status').textContent).toContain('Loading');
    expect((await screen.findByRole('alert')).textContent).toContain('unavailable');
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    const bing = await screen.findByRole('textbox', { name: /bing webmaster/i });
    fireEvent.change(bing, { target: { value: 'https://example.org' } });
    fireEvent.click(screen.getByRole('button', { name: /^save /i }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Saved.'));
    expect(JSON.parse(String(request.mock.calls.at(-1)?.[1]?.body))).toEqual({
      publicWebsiteUrl: config.publicWebsiteUrl,
      searchConsoleSiteUrl: config.searchConsoleSiteUrl,
      bingSiteUrl: 'https://example.org',
    });
    view.rerender(<GrowthPropertySettings canManage={false} />);
    expect(screen.queryByRole('button', { name: /^save /i })).toBeNull();
    expect((bing as HTMLInputElement).readOnly).toBe(true);
  } finally {
    view.unmount();
    request.mockRestore();
  }
});

