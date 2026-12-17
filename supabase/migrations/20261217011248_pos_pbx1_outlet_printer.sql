-- Non-secret outlet preferences only. USB grants remain local to each Android/Windows browser.
do $printer$
declare
 scope constant text := $s$organization_id='paanagam' and outlet_id='branch_valayapatty'
  and collection_path='posInventory/branch_valayapatty/settings' and document_id='printer_pbx1'$s$;
 valid constant text := $v$body->>'model'='PBX1' and body->>'mode' in ('usb','browser','android','off')
  and body->'width' in ('58'::jsonb,'80'::jsonb) and jsonb_typeof(body->'auto')='boolean'
  and jsonb_typeof(body->'version')='number' and (body->>'version') ~ '^[0-9]{1,9}$'
  and jsonb_typeof(body->'vendor')='number' and jsonb_typeof(body->'product')='number'
  and (body->>'vendor')::integer between 0 and 65535 and (body->>'product')::integer between 0 and 65535
  and body - array['model','mode','width','auto','version','vendor','product']='{}'::jsonb$v$;
begin
 if not exists(select from pg_class where oid='pos.checkout_candidate_documents'::regclass and relrowsecurity and relforcerowsecurity)
 then raise exception 'POS RLS required'; end if;
 if not exists(select from pg_policy where polrelid='pos.checkout_candidate_documents'::regclass and polname='printer_pbx1_insert') then
  execute format('create policy printer_pbx1_insert on pos.checkout_candidate_documents for insert to paanagam_pos_runtime with check ((%s) and (%s))',scope,valid);
 end if;
 if not exists(select from pg_policy where polrelid='pos.checkout_candidate_documents'::regclass and polname='printer_pbx1_update') then
  execute format('create policy printer_pbx1_update on pos.checkout_candidate_documents for update to paanagam_pos_runtime using (%s) with check ((%s) and (%s))',scope,scope,valid);
 end if;
end $printer$;
insert into pos.checkout_candidate_documents(organization_id,outlet_id,collection_path,document_id,body)
values('paanagam','branch_valayapatty','posInventory/branch_valayapatty/settings','printer_pbx1',
 '{"model":"PBX1","mode":"usb","width":80,"auto":true,"version":0,"vendor":0,"product":0}')
on conflict (organization_id,outlet_id,collection_path,document_id) do nothing;
