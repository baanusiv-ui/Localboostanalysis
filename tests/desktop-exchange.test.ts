import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarDays,readDesktop} from '../src/lib/desktopExchange.ts';

const now=Date.parse('2026-03-02T10:00:00Z');
function setup(mode='ok'){
  const seen:string[]=[];
  const fetchImpl:typeof fetch=async(url,init)=>{
    assert.equal(init?.method??'GET','GET');
    assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer fixture');
    assert.equal(init?.cache,'no-store');
    if(mode==='disabled')return Response.json({state:'disabled'},{status:503});
    const query=new URL(String(url),'https://example.invalid').searchParams;
    const start=query.get('start')!,end=query.get('end')!;
    const replies:unknown[]=[];
    for(let t=Date.parse(start);t<=Date.parse(end);t+=86400000){
      const day=new Date(t).toISOString().slice(0,10);
      seen.push(day);
      const missing=mode==='missing'&&day===start;
      const bills=mode==='zero'?0:2;
      replies.push({ok:true,day,revision:1,authoritative:mode==='invalid',state:missing?'missing':'candidate',
        publishedAt:day+'T06:00:00Z',snapshot:missing?null:{
          totals:{bills,netRevenuePaise:bills*1750},
          hourlySales:[{hour:7,bills:mode==='partial'?1:bills}],
          productDemand:[{productId:'tea',grossUnitsSold:bills}]
        }});
    }
    assert.ok(replies.length<=62);
    return Response.json({ok:true,authoritative:false,start,end,replies});
  };
  return {seen,options:{getToken:async()=>'fixture',fetchImpl}};
}
test('annual chunks cover each day once and sum integer paise',async()=>{
  const {seen,options}=setup();
  const d=await readDesktop('2025',now,options);
  assert.deepEqual(seen,calendarDays('2025',now));
  assert.equal(seen.length,365);
  assert.equal(d?.sales,12775);
  assert.equal(d?.average,17.5);
  assert.equal(d?.trend.length,12);
  assert.deepEqual(d?.hours,[730,0,0,0,0]);
  assert.deepEqual(d?.products,[['tea',730]]);
});
test('IST cutoff, future months and leap days',()=>{
  assert.equal(calendarDays('2024-02',now).length,29);
  assert.equal(calendarDays('2026-03',Date.parse('2026-03-01T18:30:00Z')).length,2);
  assert.throws(()=>calendarDays('2026-04',now));
});
test('missing, zero and partial snapshots remain distinct',async()=>{
  const read=(mode:string)=>readDesktop('2026-03',now,setup(mode).options);
  const missing=await read('missing');
  assert.equal(missing?.sales,null);
  assert.equal(missing?.reported,1);
  assert.equal(missing?.products,null);
  assert.equal((await read('zero'))?.sales,0);
  assert.equal((await read('partial'))?.hours,null);
  assert.equal(await read('disabled'),null);
  await assert.rejects(read('invalid'));
});
test('no calls without owner token or after cancellation',async()=>{
  const {seen,options}=setup();
  await assert.rejects(readDesktop('2025',now,{...options,getToken:async()=>null}));
  await assert.rejects(readDesktop('2025',now,{...options,signal:AbortSignal.abort()}));
  assert.deepEqual(seen,[]);
});
