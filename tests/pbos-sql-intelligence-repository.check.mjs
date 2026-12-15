import test from 'node:test';
import assert from 'node:assert/strict';
import {createScopedIntelligenceRepository} from '../src/security/pbos-sql-intelligence-repository.mjs';
const collection='pbosGrowthAudits';
const auth={ok:true,organizationId:'org-a',outletId:'outlet-a'};
function setup(fail=false){
 const calls=[];
 let released;
 const client={query:async(sql,args)=>{calls.push([sql,args]);if(fail&&sql.startsWith('insert'))throw Error('write error');return {rows:sql.startsWith('select body')?[{body:{score:1}}]:[]};},release(v){released=v;}};
 return {calls,repo:createScopedIntelligenceRepository({pool:{connect:async()=>client},authorization:auth}),released:()=>released};
}
test('rejects absent verified scope',()=>assert.throws(()=>createScopedIntelligenceRepository({pool:{connect(){}},authorization:{ok:false}})));
test('all SQL is scoped and writes staged after reads',async()=>{
 const t=setup();
 await t.repo.runTransaction(async tx=>{tx.set(collection,'a',{score:2});assert.deepEqual(await tx.get(collection,'a'),{score:1});});
 assert.equal(t.calls[0][0],'BEGIN ISOLATION LEVEL SERIALIZABLE');
 assert.deepEqual(t.calls[1][1],['org-a','outlet-a',collection,'a']);
 assert.deepEqual(t.calls[2][1].slice(0,4),['org-a','outlet-a',collection,'a']);
 assert.equal(t.calls[3][0],'COMMIT');assert.equal(t.released(),false);
});
test('retired POS and unknown collections rejected',async()=>{
 const t=setup();await assert.rejects(t.repo.getDoc('pbosBills','a'));assert.equal(t.calls.at(-1)[0],'ROLLBACK');
});
test('unsupported nested filters and unsafe integer values rejected',async()=>{
 const t=setup();await assert.rejects(t.repo.queryDocs(collection,{field:'nested.field',value:1}));
 await assert.rejects(t.repo.setDoc(collection,'a',{value:9007199254740992}));
 assert.ok(!t.calls.some(([q])=>q.startsWith('insert')));
});
test('write errors rollback and do not commit',async()=>{
 const t=setup(true);await assert.rejects(t.repo.setDoc(collection,'a',{score:2}));assert.equal(t.calls.at(-1)[0],'ROLLBACK');
});
test('filter values remain parameters',async()=>{
 const t=setup();await t.repo.queryDocs(collection,{field:'kind',value:"x' OR TRUE"});
 assert.deepEqual(t.calls[1][1],['org-a','outlet-a',collection,'kind',JSON.stringify("x' OR TRUE")]);
});
