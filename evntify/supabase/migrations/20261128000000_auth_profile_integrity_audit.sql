-- ============================================================================
-- Auth & Profile Integrity (Plan Items 1 & 2)
-- Idempotent reinforcement of profiles -> auth.users ON DELETE CASCADE
-- and on_auth_user_created trigger.
-- ============================================================================

-- 1. Ensure profiles.id references auth.users(id) ON DELETE CASCADE
alter table public.profiles
  drop constraint if exists profiles_id_fkey,
  add constraint profiles_id_fkey
    foreign key (id) references auth.users(id) on delete cascade;

-- 2. Ensure the auth.users -> handle_new_user() trigger is attached
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================================
-- ONE-OFF ORPHAN AUDIT QUERIES (Run manually in Supabase SQL Editor)
-- ============================================================================
-- A) Find auth.users rows that have no matching public.profiles row:
--   select u.id, u.email, u.created_at
--   from auth.users u
--   left join public.profiles p on p.id = u.id
--   where p.id is null;
--
-- B) Find public.profiles rows that have no matching auth.users row:
--   select p.id, p.email, p.student_number, p.created_at
--   from public.profiles p
--   left join auth.users u on u.id = p.id
--   where u.id is null;
