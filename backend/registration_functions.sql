-- Apply in the Supabase SQL editor after confirming that events has `capacity`
-- and `status`, and registrations has `id`, `event_id`, `user_id` columns.
-- The per-event transaction lock serializes seat claims and cancellations.
alter table public.events add column if not exists description text;
alter table public.events add column if not exists category text;
alter table public.events add column if not exists event_date date;
alter table public.events add column if not exists start_time time;
alter table public.events add column if not exists end_time time;
alter table public.events add column if not exists location text;

create or replace function public.register_for_event(p_user_id uuid, p_event_id uuid)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  event_capacity integer;
  event_status text;
  registered_count integer;
  result_row public.registrations%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_event_id::text, 0));
  select capacity, status into event_capacity, event_status
    from public.events where id = p_event_id for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if lower(coalesce(event_status, 'open')) in ('closed', 'cancelled', 'canceled') then
    raise exception 'Registration is closed for this event' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.registrations where user_id = p_user_id and event_id = p_event_id) then
    raise exception 'You are already registered for this event' using errcode = '23505';
  end if;
  select count(*) into registered_count from public.registrations where event_id = p_event_id;
  if event_capacity is not null and registered_count >= event_capacity then
    raise exception 'This event is full' using errcode = 'P0001';
  end if;
  insert into public.registrations (user_id, event_id)
    values (p_user_id, p_event_id) returning * into result_row;
  return to_jsonb(result_row);
end;
$$;

create or replace function public.cancel_registration(p_registration_id uuid)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  result_row public.registrations%rowtype;
  target_event_id uuid;
begin
  select event_id into target_event_id from public.registrations
    where id = p_registration_id;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(target_event_id::text, 0));
  delete from public.registrations where id = p_registration_id returning * into result_row;
  if not found then return null; end if;
  return to_jsonb(result_row);
end;
$$;

revoke all on function public.register_for_event(uuid, uuid) from public;
revoke all on function public.cancel_registration(uuid) from public;
grant execute on function public.register_for_event(uuid, uuid) to anon, authenticated;
grant execute on function public.cancel_registration(uuid) to anon, authenticated;

-- The app deliberately has no authentication. This permits its public
-- student-switching UI to cancel a registration. Anyone with the publishable
-- key can therefore delete registration rows; use Supabase Auth and an
-- ownership policy instead if that is not acceptable for your deployment.
grant delete on table public.registrations to anon, authenticated;
drop policy if exists "CampusConnect no-auth registration cancellation" on public.registrations;
create policy "CampusConnect no-auth registration cancellation"
  on public.registrations for delete to anon, authenticated using (true);

-- Event management also has no authenticated identity in this app.
grant insert, update, delete on table public.events to anon, authenticated;
drop policy if exists "CampusConnect no-auth event management" on public.events;
create policy "CampusConnect no-auth event management"
  on public.events for all to anon, authenticated using (true) with check (true);

-- Remove the single temporary row created during the live registration check.
delete from public.registrations
where user_id = 'de000000-0000-4000-8000-000000000003'::uuid
  and event_id = 'de100000-0000-4000-8000-000000000003'::uuid
  and created_at = '2026-12-30 17:10:35.015647+00'::timestamptz;

-- Make PostgREST expose the newly created RPCs immediately.
notify pgrst, 'reload schema';
