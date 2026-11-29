-- ============================================================================
-- Venues update (Plan Item 11)
-- 1. Add is_active flag on venues.
-- 2. Insert the 3 new distinct venues with confirmed floor/building details
--    and placeholder capacities (-- TODO(owner): confirm capacity).
-- 3. Re-assign any events & venue_closures referencing UE Theater to
--    LCT Auditorium, then deactivate UE Theater.
-- ============================================================================

alter table public.venues
  add column if not exists is_active boolean not null default true;

-- TODO(owner): confirm capacity for each of the 3 new venues
insert into public.venues (name, details, capacity, is_active)
select v.name, v.details, v.capacity, true
from (
  values
    ('EN Multipurpose Hall 1', 'Engineering Building 3rd Floor', 200), -- TODO(owner): confirm capacity
    ('EN Multipurpose Hall', 'Engineering Building 3rd Floor', 200),   -- TODO(owner): confirm capacity
    ('LCT Auditorium', 'Lucio Tan Building 5th Floor', 300)            -- TODO(owner): confirm capacity
) as v(name, details, capacity)
where not exists (
  select 1 from public.venues existing
  where lower(trim(existing.name)) = lower(trim(v.name))
);

-- Re-assign events & closures from UE Theater to LCT Auditorium, then deactivate UE Theater
do $$
declare
  v_ue_id uuid;
  v_lct_id uuid;
begin
  select id into v_ue_id
  from public.venues
  where lower(trim(name)) = 'ue theater'
  limit 1;

  select id into v_lct_id
  from public.venues
  where lower(trim(name)) = 'lct auditorium'
  limit 1;

  if v_ue_id is not null and v_lct_id is not null then
    update public.events
    set venue_id = v_lct_id
    where venue_id = v_ue_id;

    update public.venue_closures
    set venue_id = v_lct_id
    where venue_id = v_ue_id;
  end if;

  if v_ue_id is not null then
    update public.venues
    set is_active = false
    where id = v_ue_id;
  end if;
end $$;
