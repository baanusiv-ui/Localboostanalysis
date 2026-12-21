import React from 'react';
import {apiRequest} from '../lib/api';
import {SmartConnectPanel, type SmartConnectSummary} from './SmartConnectPanel';

async function readLegacy() {
  return (await apiRequest<{smartConnect:SmartConnectSummary}>('/api/v1/pbos/smartconnect/summary')).smartConnect;
}
export function SmartConnectMetricsWidget() {
  return <SmartConnectPanel read={readLegacy}/>;
}
