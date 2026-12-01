import test from 'node:test';
import assert from 'node:assert/strict';
import { planDestinationRecordImport, buildDefaultRemoteConnection, executeDistributedHandshake } from '../src/services/ecosystem-federation-service.ts';
import { getEnvDefaultAiConfig, getModelForProvider, getActiveAiProviderSummary, validateModelIdForProvider } from '../src/services/ai-provider.ts';
import { parseMetaWebhookMessages, enqueuePendingWebhookMessages, drainPendingWebhookMessages, registerRuntimeWhatsappWebhookConfig } from '../src/lib/whatsapp.ts';

test('WhatsApp phone IDs cannot bypass tenant ownership and unregistered phone events remain quarantined until binding',()=>{
 const messages=(phoneId:string,id:string)=>parseMetaWebhookMessages({object:'whatsapp_business_account',entry:[{changes:[{value:{metadata:{phone_number_id:phoneId},messages:[{id,from:'919990000001',type:'text',text:{body:'Controlled tenant fixture'}}]}}]}]});
 const phone='1111111100901';registerRuntimeWhatsappWebhookConfig({restaurantId:9901,phoneNumberId:phone});
 enqueuePendingWebhookMessages(messages(phone,'wamid.tenant-registered'),9902);
 assert.equal(drainPendingWebhookMessages({restaurantId:9902,phoneNumberId:phone}).length,0);
 assert.equal(drainPendingWebhookMessages({restaurantId:9901,phoneNumberId:phone}).length,1);
 const unknown='1111111100903';enqueuePendingWebhookMessages(messages(unknown,'wamid.tenant-unregistered'),9902);
 assert.equal(drainPendingWebhookMessages({restaurantId:9902,phoneNumberId:unknown}).length,0);
 registerRuntimeWhatsappWebhookConfig({restaurantId:9903,phoneNumberId:unknown});
 assert.equal(drainPendingWebhookMessages({restaurantId:9903,phoneNumberId:unknown}).length,1);
});

test('SOP imports cannot bypass material approval, overwrite local finance or forge an approver even with auto-sync enabled',()=>{
 const recipe={title:'Fixture recipe',sourceRecordId:'recipe-fixture',sourceVersion:'2',ingredients:[{name:'Milk',quantity:100,unit:'ml',notes:{temperature:4}}],allergens:['dairy'],sellingPrice:999,historicalCost:1,inventoryQty:500,status:'active',activationStatus:'active',approvedByEmail:'forged@fixture.test',approvedAt:'2026-01-01'};
 const result=planDestinationRecordImport({restaurantId:1,ownerUid:'owner',sourceProjectId:'paanagam-sop',datasetId:'sop_approved_recipes',incomingRecords:[recipe],existingImports:[],requireApprovalForMaterialChanges:false});
 const row=result.toWrite[0];assert.equal(result.pendingApprovalCount,1);assert.equal(result.autoActivatedCount,0);assert.equal(row.activationStatus,'pending_approval');assert.equal(row.data.status,'pending_approval');
 for(const key of ['sellingPrice','historicalCost','inventoryQty'])assert.equal(row.data[key],undefined);
 assert.deepEqual(row.data.ingredients,recipe.ingredients);assert.equal(row.approvedAt,null);assert.equal(row.approvedByEmail,null);assert.equal(row.data.approvedByEmail,null);
 const retry=planDestinationRecordImport({restaurantId:1,ownerUid:'owner',sourceProjectId:'paanagam-sop',datasetId:'sop_approved_recipes',incomingRecords:[recipe],existingImports:[row],requireApprovalForMaterialChanges:false});assert.equal(retry.duplicatesSkipped,1);assert.equal(retry.toWrite.length,0);
});
test('identity-only handshakes never invent a session, granted permissions or live connectivity',async()=>{
 const connection=buildDefaultRemoteConnection(1,'owner','paanagam-ai-pos');connection.currentDeploymentUri='firebase://configured-identity';
 const result=await executeDistributedHandshake({connection,fetchImpl:(()=>{throw new Error('No network probe should be claimed');}) as typeof fetch});
 assert.equal(result.ok,false);assert.equal(result.status,'disconnected');assert.equal(result.handshakeAt,null);assert.equal(result.sessionExpiresAt,null);assert.deepEqual(result.grantedPermissions,[]);assert.equal(result.remoteFirestoreDatabaseId,connection.remoteFirestoreDatabaseId);assert.notEqual(result.remoteFirebaseProjectId,result.remoteFirestoreDatabaseId);
});
test('provider defaults select provider-compatible models and reflect explicit configuration without enabling paid fallback',()=>{
 const keys=['AI_PRIMARY_PROVIDER','AI_FALLBACK_PROVIDER','AI_FALLBACK_ENABLED','OPENAI_MODEL'];const prior=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{
   for(const k of keys)delete process.env[k];
   const defaults=getEnvDefaultAiConfig();assert.equal(defaults.primaryProvider,'gemini');assert.equal(defaults.fallbackEnabled,false);assert.equal(defaults.approvePaidFallback,false);
   for(const provider of ['openai','gemini','openrouter'] as const)assert.equal(validateModelIdForProvider(provider,getModelForProvider(defaults,provider)).valid,true);
   process.env.AI_PRIMARY_PROVIDER='openrouter';const summary=getActiveAiProviderSummary();assert.equal(summary.provider,'openrouter');assert.equal(summary.model,'openrouter/free');assert.equal(summary.paidFallbackBlocked,true);assert.equal(summary.fallbackEnabled,false);
 }finally{for(const k of keys){if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k];}}
});
