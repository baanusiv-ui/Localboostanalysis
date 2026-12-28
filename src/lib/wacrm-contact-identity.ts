// WACRM 0.8.0 phone-utils.ts/contact dedupe concept, adapted for exact signed
// Meta identities only. Copyright (c) 2026 Arnas Donauskas; MIT license in
// third_party/wacrm/LICENSE. Never fuzzy-merge trunk variants or infer consent.
export function canonicalMetaContact(from:unknown,waId:unknown=from):string|null{
 if(typeof from!=='string'||typeof waId!=='string'||!/^\+?[1-9]\d{7,14}$/.test(from)||!/^\+?[1-9]\d{7,14}$/.test(waId))return null;
 const a=from.replace(/^\+/,''),b=waId.replace(/^\+/,'');
 return a===b?a:null;
}
