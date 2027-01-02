// Official SDK; browser-side publishable key only. Candidate tab storage isolates sessions.
import {createClient} from '@supabase/supabase-js';
import {PRODUCTION_SUPABASE_URL,isValidPublishableKey} from './env-config.mjs';
export const SUPABASE_URL=PRODUCTION_SUPABASE_URL;
export function createCandidateBrowserClient(publishableKey,storage,options={}){
 const mode=options.stagingMode===true?'staging':'production';
 const endpoint=typeof options.supabaseUrl==='string'&&options.supabaseUrl.trim()?options.supabaseUrl.trim():SUPABASE_URL;
 if(!isValidPublishableKey(publishableKey,mode))throw Error('Expected Supabase publishable key');
 return createClient(endpoint,publishableKey,{auth:{flowType:'pkce',storage,storageKey:mode==='staging'?'paanagam-pbos-staging-auth':'paanagam-pbos-candidate-auth',persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
}
