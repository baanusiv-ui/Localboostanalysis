alter table pos.staff_invitations add column revoked_by uuid references auth.users(id) on delete restrict, add column revoked_at timestamptz;
alter table pos.staff_invitations add constraint pos_invite_revocation_audit_check check ((state='revoked' and revoked_by is not null and revoked_at is not null and invited_user_id is not null and revoked_by<>invited_user_id) or (state<>'revoked' and revoked_by is null and revoked_at is null));
alter table pos.staff_invitations add constraint pos_invite_revocation_time_check check(revoked_at is null or revoked_at>=created_at);
comment on column pos.staff_invitations.revoked_at is 'Audited POS-only access revocation. Does not delete the shared identity, revoke PBOS membership or globally sign out Supabase sessions.';
