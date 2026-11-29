-- ============================================================================
-- Optional pg_cron job: mark past events as 'completed' (Plan Item 4)
-- Safely no-ops if pg_cron is not enabled in the target Postgres instance.
-- ============================================================================

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('eventify_complete_past_events')
    where exists (
      select 1 from cron.job where jobname = 'eventify_complete_past_events'
    );

    perform cron.schedule(
      'eventify_complete_past_events',
      '*/15 * * * *',
      $job$
        update public.events
        set status = 'completed'
        where status in ('open', 'scheduled', 'ongoing')
          and coalesce(ends_at, starts_at + interval '2 hours') < now();
      $job$
    );
  end if;
end $$;
