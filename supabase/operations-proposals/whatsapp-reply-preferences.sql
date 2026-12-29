-- No duplicate customer store. Signed preference events expire with the inbox.
create view pbos.whatsapp_reply_preferences with (security_invoker=true, security_barrier=true) as
with inbox as (
 select organization_id,outlet_id,event_id,body->'binding' as binding,
   body->>'ownership' as ownership,body->>'preference' as preference,
   coalesce(body->>'recipient',body#>>'{payload,entry,0,changes,0,value,messages,0,from}') as recipient,
   case when coalesce(body->>'signedAt',body#>>'{payload,entry,0,changes,0,value,messages,0,timestamp}') ~ '^[0-9]{10}$'
     then coalesce(body->>'signedAt',body#>>'{payload,entry,0,changes,0,value,messages,0,timestamp}')::bigint end as ts
 from pbos.whatsapp_inbox
 where organization_id='paanagam' and outlet_id='branch_valayapatty'
   and body->>'kind'='message' and received_at>now()-interval '2 days'
), latest as (
 select distinct on(binding,recipient) binding,recipient,event_id,ts,preference
 from inbox where ownership='pbos_preference_v1' and preference in ('granted','revoked')
 order by binding,recipient,ts desc nulls first,(preference='revoked') desc,event_id
)
select i.organization_id,i.outlet_id,i.event_id,true as complete,
 jsonb_build_array(p.binding || jsonb_build_object(
  'recipient',p.recipient,'purpose','customer_reply','state',p.preference,
  'source','verified_existing_preference','evidenceId',p.event_id,'version',p.ts,
  'observedAt',p.ts*1000,'expiresAt',(p.ts+86400)*1000)) as preferences
from inbox i join latest p using(binding,recipient)
where i.ownership='pbos_customer_v1' and p.ts is not null and
 (p.preference='revoked' or (p.ts<i.ts and p.ts>extract(epoch from now())-86370));
revoke all on pbos.whatsapp_reply_preferences from public,anon,authenticated,service_role;
grant select on pbos.whatsapp_reply_preferences to paanagam_pbos_runtime;
