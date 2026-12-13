// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DailyActivityHeatmap } from '../../src/components/DailyActivityHeatmap';
import type { WorkspaceData } from '../../src/lib/api';

vi.mock('../../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/api')>();
  return {
    ...actual,
    apiRequest: vi.fn().mockResolvedValue({ posts: [], items: [], messages: [] }),
  };
});

function createMinimalWorkspace(): WorkspaceData {
  const nowIso = new Date().toISOString();
  return {
    restaurant: {
      id: 1,
      organisationId: 1,
      name: 'Paanagam Café',
      cuisineCategories: ['South Indian'],
      services: ['Dine-in'],
      brandDescription: 'Traditional filter coffee & heritage beverages',
      brandVoice: 'Warm',
      targetCustomers: 'Families',
      serviceArea: 'Valayapatty, Namakkal',
      languages: ['en', 'ta'],
      brandColors: { primary: '#3B261C', secondary: '#C66A32', accent: '#D6A437' },
      website: 'https://paanagam.example.test',
      logoUrl: '',
      coverImageUrl: '',
    },
    locations: [],
    menuItems: [],
    integrations: [
      {
        id: 1,
        restaurantId: 1,
        provider: 'google_business',
        accountIdentity: 'Paanagam Café',
        status: 'connected',
        permissions: [],
        lastSyncAt: nowIso,
        tokenExpiresAt: null,
      },
    ],
    reviews: [
      {
        id: 10,
        restaurantId: 1,
        source: 'google',
        authorName: 'Test Diner',
        rating: 5,
        text: 'Great filter coffee',
        sentiment: 'positive',
        createdAt: nowIso,
      } as any,
    ],
    contentItems: [],
    campaigns: [],
    aiInsights: [],
    analytics: null,
  } as unknown as WorkspaceData;
}

function mockMatchMedia(reducedMotion: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: reducedMotion && query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('DailyActivityHeatmap regression (Incognito / non-reduced-motion D3 transition crash)', () => {
  beforeEach(() => {
    mockMatchMedia(false);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders 7x24 heatmap cells cleanly with prefers-reduced-motion=false without invoking d3-transition', () => {
    const { container } = render(
      <DailyActivityHeatmap
        workspace={createMinimalWorkspace()}
        onNavigate={() => {}}
      />
    );

    expect(screen.getByText('Daily Customer Engagement Heatmap')).toBeTruthy();

    const cellRects = container.querySelectorAll('svg rect[role="button"]');
    expect(cellRects.length).toBe(168);

    const firstStyle = cellRects[0].getAttribute('style') || '';
    expect(firstStyle).toContain('transition');
    expect(firstStyle).toContain('160ms');
  });

  it('renders cleanly with prefers-reduced-motion=true and disables CSS fill transitions', () => {
    mockMatchMedia(true);

    const { container } = render(
      <DailyActivityHeatmap
        workspace={createMinimalWorkspace()}
        onNavigate={() => {}}
      />
    );

    const cellRects = container.querySelectorAll('svg rect[role="button"]');
    expect(cellRects.length).toBe(168);

    const firstStyle = cellRects[0].getAttribute('style') || '';
    expect(firstStyle).toContain('transition: none');
  });
});

describe('Executive dashboard heatmap wiring', () => {
  it('mounts the corrected heatmap in the active overview with a local error boundary and retained navigation', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    const route = app.split("case 'executive_dashboard:business_summary':")[1]?.split("case '")[0] || '';
    expect(route).toContain('<MasterDashboardModule');
    expect(route).toContain('subTab="overview"');
    expect(route).toContain('workspace={workspace}');
    const dashboard = readFileSync('src/components/modules/MasterDashboardModule.tsx', 'utf8');
    const overview = dashboard.split("subTab === 'overview' && (")[1]?.split("subTab === 'daily_briefing' && (")[0] || '';
    expect(overview).toContain('<DailyActivityHeatmap');
    expect(overview).toContain('workspace.restaurant.id === restaurantId');
    expect(overview).toContain('<ModuleErrorBoundary moduleLabel="Daily Customer Engagement Heatmap"');
    expect(overview).toContain("onNavigateTarget('marketing', 'content_studio')");
    expect(overview).toContain("onNavigateTarget('seo_geo', 'digital_growth')");
    expect(overview).toContain("onNavigateTarget('executive_dashboard', 'connection_health')");
  });
});
