import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localSummary} from '../src/services/local-observations.mjs';
import {localIntent} from '../src/services/search-dimension-evidence.mjs';
import {dailyPeriod} from '../src/services/growth-index-evidence.mjs';

const first='2025-01-01T01:00:00.000Z',last='2025-01-08T01:00:00.000Z';
const doc={schemaVersion:1,source:'reviewed_manual_observation',organizationId:'paanagam',outletId:'branch_valayapatty',reviewedAt:last};
const point={kind:'google_maps',observedAt:first,query:'coffee',competitor:'Example',latE5:1100000,lngE5:7800000,language:'ta',device:'mobile',depth:10,rank:6,competitorRank:4};
test('same point improvement, different point and unranked withheld',()=>{
 const rows=[point,{...point,observedAt:last,rank:2},{...point,latE5:1100001,rank:null}];
 assert.deepEqual(localSummary({...doc,rows}).maps.map(r=>r.improvement),[4,null]);
 for(const change of [{rank:11},{rank:4},{depth:0},{latE5:99999999},{observedAt:'bad'}])
  assert.throws(()=>localSummary({...doc,rows:[{...point,...change}]}));
 assert.throws(()=>localSummary({...doc,rows:[point,point]}));
 for(const change of [{outletId:'other'},{organizationId:'other'},{source:'unverified'}])
  assert.throws(()=>localSummary({...doc,...change,rows}));
});
test('latest reviewed link status and unique hosts',()=>{
 const link={kind:'backlink',observedAt:first,sourcePage:'https://example.org/a',target:'https://96degree.co.in/',present:true,area:'Namakkal'};
 const rows=[link,{...link,sourcePage:'https://www.example.org/b'}];
 assert.equal(localSummary({...doc,rows}).referringHosts,1);
 assert.equal(localSummary({...doc,rows:[{...link,observedAt:last,present:false},link]}).referringHosts,0);
 assert.throws(()=>localSummary({...doc,rows:[{...link,sourcePage:link.target}]}));
});
test('explicit local queries only',()=>{
 assert.equal(localIntent('tea in Valayapatty'),'Place name');
 assert.equal(localIntent('நாமக்கல் coffee'),'Place name');
 assert.equal(localIntent('café NEAR ME'),'Proximity');
 assert.equal(localIntent('near meadows'),null);
});
test('future retrieval cannot qualify for momentum',()=>{
 const rows=Array.from({length:7},(_,i)=>({day:'2025-01-0'+(i+1),impressions:1,retrievedAt:last}));
 assert.equal(dailyPeriod(rows,{startDate:rows[0].day,endDate:rows[6].day},Date.parse(last)-120000).state,'invalid');
});
test('identified competition is separated from legacy rows and other listing IDs',()=>{
 const identified={...point,locationId:'locations/10795263805288867929',competitorPlaceId:'place_fixture',evidenceRef:'ref_1'};
 const current={...identified,observedAt:last,evidenceRef:'ref_2',rank:3,competitorRank:7};
 const r=localSummary({...doc,rows:[point,identified,current,{...current,competitorPlaceId:'another'}]});
 assert.equal(r.maps.length,3);
 assert.equal(r.maps[1].rankGap,-4);
 assert.equal(r.maps[1].competitorImprovement,-3);
 assert.equal(r.maps[2].improvement,null);
 for(const patch of [{locationId:'other'},{evidenceRef:null},{competitorPlaceId:''}]){
  assert.throws(()=>localSummary({...doc,rows:[{...identified,...patch}]}));
 }
});
test('link evidence preserves reviewed public paths and distinguishes loss from absence',()=>{
 const link={kind:'backlink',sourcePage:'https://example.org/story',observedAt:first,target:'https://96degree.co.in/',present:true,area:'Namakkal',linkType:'editorial',relevance:'local'};
 const r=localSummary({...doc,rows:[link,{...link,observedAt:last,present:false}]});
 assert.equal(r.backlinks[0].change,'Lost');
 assert.equal(r.backlinks[0].sourcePage,link.sourcePage);
 assert.throws(()=>localSummary({...doc,rows:[{...link,sourcePage:link.sourcePage+'?contact=private'}]}));
});
