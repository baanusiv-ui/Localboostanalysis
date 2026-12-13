import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { GrowthPropertySettings } from '../../src/components/growth/GrowthPropertySettings';
import * as api from '../../src/lib/api';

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

