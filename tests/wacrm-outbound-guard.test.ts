import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Supabase inbox exposes no outbound transport or send route',()=>{
 const source=readFileSync('src/services/candidate-whatsapp.mjs','utf8');
 const inbox=source.slice(source.indexOf('export function createPbosInboxReadRouter'),source.indexOf('export function createPbosCallback'));
 assert.deepEqual([...inbox.matchAll(/router\.post\('([^']+)'/g)].map(m=>m[1]),['/review']);
 assert.doesNotMatch(source,/graph\.facebook\.com|dispatchWhatsappOutboundMessage|whatsapp-service|\bfetch\s*\(/);
});
