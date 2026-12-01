import test from 'node:test';
import assert from 'node:assert/strict';
import { localProfileReadiness } from '../src/config/growthProfileEvidence.ts';
const profile={connected:true,verifiedSource:true,lastSyncedAt:'2026-11-29T00:00:00Z',completenessScore:100};
test('local evidence requires verified connected timestamped profile',()=>{assert.equal(localProfileReadiness(undefined),null);assert.equal(localProfileReadiness({...profile,verifiedSource:false}),null);assert.equal(localProfileReadiness({...profile,lastSyncedAt:'invalid'}),null);assert.equal(localProfileReadiness({...profile,completenessScore:null}),null);assert.equal(localProfileReadiness({...profile,completenessScore:101}),null);});
test('profile completeness check does not imply overall local ranking',()=>{assert.equal(localProfileReadiness(profile)?.score,100);assert.equal(localProfileReadiness({...profile,completenessScore:80})?.score,0);assert.equal(localProfileReadiness({...profile,completenessScore:80})?.completeness,80);});
