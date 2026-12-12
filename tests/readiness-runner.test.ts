import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { discoverTestSuites } from '../scripts/test-inventory.mjs';
import { assertLocalTestHost } from '../scripts/test-network-guard.mjs';

test('readiness discovery assigns retained tests once and excludes retired POS UI acceptance',()=>{
 const groups=discoverTestSuites();const all=Object.values(groups).flat();
 assert.equal(new Set(all).size,all.length);
 for(const name of ['tests/pbos-capital-terms.test.ts','tests/readiness-runner.test.ts','tests/integration.test.ts','tests/g1-finance-rbac.emulator.test.ts'])assert.ok(groups.node.includes(name));
 assert.ok(groups.vitest.includes('tests/g1-certification.emulator.test.ts'));
 assert.ok(groups.vitest.includes('tests/original-pos/src/__tests__/businessOs.test.ts'));
 assert.ok(!groups.ui.includes('tests/ui/canonical-pos.test.tsx'), 'Retired POS UI must not gate PBOS Intelligence & Growth');
 assert.ok(groups.ui.includes('tests/ui/intelligence-growth.test.tsx'));
 assert.ok(groups.emulator.includes('tests/emulator/pbos-firestore.test.ts'));
});
test('test network guard blocks external fetch and sockets before connecting, while permitting loopback fixtures',async()=>{
 for(const host of ['example.com','169.254.169.254','8.8.8.8','firestore.googleapis.com'])assert.throws(()=>assertLocalTestHost(host),/TEST_EXTERNAL_NETWORK_BLOCKED/);
 for(const host of ['localhost','127.0.0.1','::1'])assert.doesNotThrow(()=>assertLocalTestHost(host));
 assert.throws(()=>globalThis.fetch('https://example.com/'),/TEST_EXTERNAL_NETWORK_BLOCKED/);
 const socket=new net.Socket();assert.throws(()=>socket.connect({host:'firestore.googleapis.com',port:443}),/TEST_EXTERNAL_NETWORK_BLOCKED/);socket.destroy();
 const server=net.createServer(socket=>socket.end('fixture'));
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 try { const data=await new Promise<string>((resolve,reject)=>{const client=net.createConnection({host:'127.0.0.1',port:(server.address() as net.AddressInfo).port});client.on('data',chunk=>resolve(String(chunk)));client.on('error',reject);});assert.equal(data,'fixture'); }
 finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
