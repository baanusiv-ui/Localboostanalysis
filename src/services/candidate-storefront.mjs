import express from 'express';

const paths=['/ta','/en','/hi','/api/menu'];
async function probe(path,request){
  const started=Date.now();
  try {
    const response=await request('https://96degree.co.in'+path,{
      method:'GET',redirect:'manual',credentials:'omit',cache:'no-store',
      signal:AbortSignal.timeout(8000)
    });
    const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    await response.body?.cancel();
    const expected=path==='/api/menu'?'application/json':'text/html';
    return {path,status:response.status,available:response.status===200 && type===expected,elapsedMs:Date.now()-started};
  }catch{return {path,status:null,available:false,elapsedMs:Date.now()-started};}
}

export function createStorefrontRouter({scope,authorize},request=fetch){
  if(scope.organizationId!=='paanagam'||scope.outletId!=='branch_valayapatty')throw Error('Unexpected outlet');
  const router=express.Router();
  let last;
  router.get('/',async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(Object.keys(req.query).length)return res.sendStatus(400);
    try{
      const a=await authorize({authorization:req.get('authorization'),...scope});
      if(!a?.ok||a.aal!=='aal2'||a.role!=='OWNER'||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.sendStatus(403);
      const now=Date.now();
      if(!last||now-last.started>=60000){
        last={started:now,results:Promise.all(paths.map(path=>probe(path,request)))};
      }
      const check=last;
      res.json({checkedAt:new Date(check.started).toISOString(),results:await check.results});
    }catch{res.sendStatus(503);}
  });
  return router;
}
