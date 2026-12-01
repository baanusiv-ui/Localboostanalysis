import test from 'node:test';
import assert from 'node:assert/strict';
import {publicAuditUrl,parsePageSpeed} from '../src/config/pageSpeedEvidence.ts';
test('audit rejects private-looking or credential-bearing URL inputs',()=>{for(const url of ['http://example.com','https://localhost','https://127.0.0.1','https://user:pass@example.com','https://example.com/?token=x','https://foo.internal'])assert.throws(()=>publicAuditUrl(url));assert.equal(publicAuditUrl('https://example.com'),'https://example.com/');});
test('PageSpeed preserves missing scores and requires provenance',()=>{const lighthouseResult={finalUrl:'https://example.com',fetchTime:'2026-11-30T00:00:00Z',categories:{performance:{score:0.87}}};assert.equal(parsePageSpeed({lighthouseResult},'mobile').score,87);assert.equal(parsePageSpeed({lighthouseResult:{...lighthouseResult,categories:{}}},'desktop').score,null);assert.throws(()=>parsePageSpeed({},'mobile'));});
