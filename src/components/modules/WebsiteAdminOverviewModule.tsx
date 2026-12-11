import React from 'react';
import {Globe,MessageSquare,QrCode,Workflow,BarChart3,Settings,ExternalLink,Megaphone} from 'lucide-react';

export type NativeAdminDestination = 'inbox'|'qr'|'analytics'|'automations'|'setup'|'campaigns';
export function WebsiteAdminOverviewModule({canOpen,onOpen}:{canOpen:(destination:NativeAdminDestination)=>boolean;onOpen:(destination:NativeAdminDestination)=>void}){
 const tools = [
  {id:'inbox',title:'Customer messages',detail:'Open PBOS conversations and AI-assisted replies',Icon:MessageSquare},
  {id:'qr',title:'WhatsApp QR',detail:'Generate a direct chat QR for the PBOS number',Icon:QrCode},
  {id:'analytics',title:'Message analytics',detail:'Review existing PBOS conversation reports',Icon:BarChart3},
  {id:'automations',title:'Reply automation',detail:'Manage existing PBOS WhatsApp rules',Icon:Workflow},
  {id:'campaigns',title:'Campaign planner',detail:'Plan and approve campaigns in the existing marketing workspace',Icon:Megaphone},
  {id:'setup',title:'WhatsApp connection',detail:'Configure the independent PBOS Cloud API account',Icon:Settings},
 ] as const;
 return <section className="space-y-4">
  <div className="rounded-xl border p-4 bg-white dark:bg-[#221712] space-y-2">
   <h2 className="font-semibold text-lg flex gap-2 items-center"><Globe className="h-5 w-5"/> Digital administration</h2>
   <p className="text-sm">Manage PBOS customer communication and campaigns in one workspace. The public website and its backend remain independent.</p>
   <a href="https://96degree.co.in" target="_blank" rel="noopener noreferrer" className="inline-flex gap-1 items-center rounded-lg border px-3 py-2 text-sm">View public website <ExternalLink className="w-4 h-4"/></a>
  </div>
  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
   {tools.filter(t=>canOpen(t.id)).map(({id,title,detail,Icon})=><button key={id} type="button" onClick={()=>onOpen(id)} className="rounded-xl border p-4 text-left bg-white dark:bg-[#221712] space-y-2 hover:border-amber-600 focus-visible:outline focus-visible:outline-2"><Icon className="h-5 w-5"/><div className="font-semibold">{title}</div><p className="text-sm opacity-80">{detail}</p></button>)}
  </div>
  <p className="text-xs opacity-80">Website content, crawler policies, offers and website-specific campaign data remain in their original system until a separate native migration is validated. No remote admin bridge or shared credentials.</p>
 </section>;
}
