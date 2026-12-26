const format='pbos-facilities-v1';
const encoder=new TextEncoder();
function encode(data:ArrayBuffer){
 const bytes=new Uint8Array(data);
 let result='';
 for(let i=0;i<bytes.length;i+=8192)result+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(result);
}
function decode(value:string){
 return Uint8Array.from(atob(value),c=>c.charCodeAt(0));
}
async function derive(pass:string,salt:Uint8Array<ArrayBuffer>){
 if(pass.trim().length<12||pass.length>256||salt.length!==16)throw Error('Invalid parameters');
 const base=await crypto.subtle.importKey('raw',encoder.encode(pass),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,hash:'SHA-256',iterations:600000},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
function validate(payload:unknown){
 const p=payload as {ok:boolean;organizationId:string;outletId:string;createdAt:string;records:unknown[]};
 if(!p?.ok||p.organizationId!=='paanagam'||p.outletId!=='branch_valayapatty'||!Number.isFinite(Date.parse(p.createdAt))||
    !Array.isArray(p.records)||p.records.length>1000)throw Error('Invalid archive scope');
 return p;
}
export async function sealFacilities(payload:unknown,pass:string){
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const plaintext=encoder.encode(JSON.stringify(validate(payload)));
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(format)},await derive(pass,salt),plaintext);
 return JSON.stringify({format,salt:encode(salt.buffer),iv:encode(iv.buffer),data:encode(encrypted)});
}
export async function verifyFacilities(text:string,pass:string){
 if(text.length>12_000_000)throw Error('Oversize archive');
 const file=JSON.parse(text);
 if(file.format!==format)throw Error('Unknown archive');
 const iv=decode(file.iv);
 if(iv.length!==12)throw Error('Invalid archive');
 const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:encoder.encode(format)},await derive(pass,decode(file.salt)),decode(file.data));
 const p=validate(JSON.parse(new TextDecoder().decode(clear)));
 return {createdAt:p.createdAt,count:p.records.length};
}
