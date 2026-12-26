/** Test-only range fixture; never used by the runtime. */
export function rangeFixture(url: unknown, makeDay:(day:string)=>object) {
 const u=new URL(String(url),'http://fixture');
 const start=u.searchParams.get('start')!,end=u.searchParams.get('end')!;
 if(!start||!end)throw Error('Expected range request');
 const count=(Date.parse(end)-Date.parse(start))/86400000+1;
 if(!Number.isInteger(count)||count<1||count>62)throw Error('Invalid fixture range');
 return {ok:true,authoritative:false,start,end,replies:Array.from({length:count},(_,i)=>makeDay(new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10)))};
}
export const missingFixture=(day:string)=>({ok:true,state:'missing',authoritative:false,snapshot:null,day});
