import test from 'node:test';
import assert from 'node:assert/strict';
import {readWebsiteMonitoringConfig} from '../src/services/website-monitoring-runtime.ts';
const env={PBOS_WEBSITE_MONITOR_ENABLED:'1',PBOS_WEBSITE_MONITOR_ORG_ID:'org',PBOS_WEBSITE_MONITOR_OUTLET_ID:'outlet',PBOS_WEBSITE_MONITOR_SITE_ID:'site',PBOS_WEBSITE_MONITOR_URL:'https://example.com/'};
test('monitoring requires explicit opt-in and is disabled in tests',()=>{assert.equal(readWebsiteMonitoringConfig({}),null);assert.equal(readWebsiteMonitoringConfig({...env,NODE_ENV:'test'}),null);assert.equal(readWebsiteMonitoringConfig(env)?.url,'https://example.com/');});
test('invalid scope or URL fails closed',()=>{assert.throws(()=>readWebsiteMonitoringConfig({...env,PBOS_WEBSITE_MONITOR_ORG_ID:''}));assert.throws(()=>readWebsiteMonitoringConfig({...env,PBOS_WEBSITE_MONITOR_URL:'http://localhost/'}));});
