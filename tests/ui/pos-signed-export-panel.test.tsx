import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PosSignedExportPanel } from '../../src/components/modules/PosSignedExportPanel';
import * as api from '../../src/lib/api';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('signed POS diagnostics are explicitly triggered and read-only, not reconciliation', async () => {
  const request = vi.spyOn(api, 'apiRequest').mockResolvedValue({status:'endpoints_responding',handshakeVerified:true,handshakeHttpStatus:200,salesHttpStatus:200,inventoryHttpStatus:200,recordsReconciled:false,recordsImported:false});
  render(<PosSignedExportPanel restaurantId={123} />);
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', {name:'Verify POS connection'}));
  await screen.findByText('Endpoints responding — data not reconciled');
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith('/api/v1/restaurants/123/pos/export-health', expect.objectContaining({method:'GET',signal:expect.anything()}));
  expect(screen.getByText('No records imported or reconciled by this check.')).toBeTruthy();
});

it('signed POS diagnostics show configuration and failed handshake honestly', async () => {
  const request = vi.spyOn(api, 'apiRequest')
    .mockRejectedValueOnce(new api.ApiRequestError('Fixture unconfigured',503,undefined,{status:'unconfigured'}))
    .mockRejectedValueOnce(new api.ApiRequestError('Fixture unavailable',503,undefined,{status:'unavailable',handshakeVerified:false,handshakeHttpStatus:503}));
  render(<PosSignedExportPanel restaurantId={123} />);
  fireEvent.click(screen.getByRole('button',{name:'Verify POS connection'}));
  await screen.findByText('Server configuration required');
  fireEvent.click(screen.getByRole('button',{name:'Verify POS connection'}));
  await screen.findByText('Export unavailable');
  expect(screen.getByText('Not verified')).toBeTruthy();
  expect(screen.getByText('HTTP 503')).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(2);
});
