// Studio exposes a single port. Route the entire candidate (including /api)
// through its own Express app. Never fall back to the legacy server on error.
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
export function devCommand(env){
 if(env.PAANAGAM_SUPABASE_CANDIDATE==='1')return ['npm','run','dev:pbos'];
 if(env.PBOS_RETAINED_CANDIDATE==='1')throw Error('Candidate mode required for retained workspaces');
 return ['tsx','server.ts'];
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [command,...args]=devCommand(process.env);
 const child=spawn(command,args,{stdio:'inherit'});
 for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>child.kill(signal));
 child.on('exit',code=>{process.exitCode=code??1;});
}
