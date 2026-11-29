-- ============================================================================
-- Campus Directory & Governance (Plan Item 14 / Appendix A)
-- Adds organizations.status, suspended_at, and suspended_reason,
-- backfilling from existing is_suspended boolean.
-- ============================================================================

alter table public.organizations
  add column if not exists status text not null default 'active'
    check (status in ('active', 'suspended')),
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_reason text;

update public.organizations
set
  status = case when is_suspended then 'suspended' else 'active' end,
  suspended_at = case when is_suspended and suspended_at is null then now() else suspended_at end
where is_suspended is true and status <> 'suspended';
