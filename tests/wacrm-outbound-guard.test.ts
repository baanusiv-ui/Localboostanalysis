import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Inbox exposes only explicit owner reply and review actions, with transport isolated',()=>{
 const source=readFileSync('src/services/candidate-whatsapp.mjs','utf8');
 const inbox=source.slice(source.indexOf('export function createPbosInboxReadRouter'),source.indexOf('export function createPbosCallback'));
 assert.deepEqual([...inbox.matchAll(/router\.post\('([^']+)'/g)].map(m=>m[1]),['/reply','/review']);
 assert.doesNotMatch(source,/graph\.facebook\.com|dispatchWhatsappOutboundMessage|whatsapp-service|\bfetch\s*\(/);
});
