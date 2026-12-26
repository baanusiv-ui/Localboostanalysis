import React from 'react';
import {expect,test} from 'vitest';
import {render,screen,cleanup} from '@testing-library/react';
import {SmartConnectPanel} from '../../src/components/SmartConnectPanel';

test('shows stale camera health, hourly counts and peak without inventing missing totals',async()=>{
 render(<SmartConnectPanel read={async()=>({status:'stale',outletId:'fixture',entriesToday:0,exitsToday:null,
  estimatedLiveOccupancy:null,peakHour:'12:00',hourlyFootfall:[{hour:'12:00',entries:3,exits:2}],
  wifiRegistrations:null,cameraHealth:{decodedFps:1,inferenceFps:0,activeTracks:0,processingError:'error'},
  lastSyncedAt:'2025-01-01T00:00:00Z'})}/>);
 try{
  expect(await screen.findByText('stale')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toMatch(/Camera/);
  expect(screen.getByRole('table').textContent).toContain('12:0032');
  expect(screen.getByText(/Peak: 12:00/)).toBeTruthy();
  expect(screen.getAllByText('—')).toHaveLength(3);
 }finally{cleanup();}
});
