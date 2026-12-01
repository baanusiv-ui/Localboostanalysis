import net from 'node:net';
import { syncBuiltinESMExports } from 'node:module';

export function assertLocalTestHost(host) {
  const value=String(host||'localhost').toLowerCase().replace(/^\[|\]$/g,'');
  if(!['localhost','127.0.0.1','::1','::ffff:127.0.0.1'].includes(value))throw new Error(`TEST_EXTERNAL_NETWORK_BLOCKED: ${value}`);
}
const connect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
  const first=Array.isArray(args[0])?args[0][0]:args[0];
  if(typeof first==='object'&&first!==null){if(!first.path)assertLocalTestHost(first.host||first.hostname);}
  else if(typeof first==='number')assertLocalTestHost(typeof args[1]==='string'?args[1]:'localhost');
  else if(typeof first==='string'&&/^\d+$/.test(first))assertLocalTestHost(typeof args[1]==='string'?args[1]:'localhost');
  else if(typeof first!=='string')throw new Error('Unsupported test socket connection');
  return connect.apply(this,args);
};
syncBuiltinESMExports();
const fetch=globalThis.fetch;
globalThis.fetch=(input,options)=>{
  const url=new URL(typeof input==='string'?input:input?.url??input?.href);
  assertLocalTestHost(url.hostname);
  return fetch(input,{...options,signal:options?.signal??AbortSignal.timeout(15000)});
};
