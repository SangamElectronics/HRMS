-- Applied to project sangam-hrms on 2026-12-14 (via Supabase MCP as "hrms_harden_and_audit_mirror").
-- The live tables pre-date 202612140001 (composite primary key owner_id+store_name+record_id), so that file's
-- "create table if not exists" was skipped. This migration is safe on either layout.
revoke all on public.hrms_records from anon, public;
revoke all on public.hrms_audit from anon, public;
revoke delete, truncate, references, trigger on public.hrms_records from authenticated;
revoke update, delete, truncate, references, trigger on public.hrms_audit from authenticated;
grant select, insert, update on public.hrms_records to authenticated;
grant select, insert on public.hrms_audit to authenticated;

-- Mirror every NEW audit record (store_name = 'audit') into the queryable hrms_audit table.
create or replace function public.hrms_mirror_audit() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if new.store_name = 'audit' then
    begin
      insert into public.hrms_audit (owner_id, actor_id, action, store_name, record_id, label, old_value, new_value, reason, created_at)
      values (
        new.owner_id, auth.uid(),
        coalesce(nullif(new.data->>'action',''), 'unknown'),
        nullif(new.data->>'store',''), nullif(new.data->>'recordId',''), new.data->>'label',
        case when jsonb_typeof(new.data->'oldValue') = 'null' then null else new.data->'oldValue' end,
        case when jsonb_typeof(new.data->'newValue') = 'null' then null else new.data->'newValue' end,
        new.data->>'reason',
        case when coalesce(new.data->>'ts','') ~ '^[0-9]+$' then to_timestamp((new.data->>'ts')::bigint / 1000.0) else now() end
      );
    exception when others then
      null;
    end;
  end if;
  return new;
end $$;

drop trigger if exists hrms_mirror_audit_trg on public.hrms_records;
create trigger hrms_mirror_audit_trg after insert on public.hrms_records
for each row execute function public.hrms_mirror_audit();
