-- =============================================================================
-- SiteWatch — Row Level Security
--
-- The web application connects as `sitewatch_app`, a role WITHOUT BYPASSRLS.
-- Every user-owned table therefore has RLS enabled and forced, so Postgres
-- itself refuses to hand one tenant another tenant's rows — even if the
-- application code forgets a `where user_id = ...` clause.
--
-- The identity used by the policies is the session GUC `app.user_id`, which
-- `src/lib/db/index.ts` sets with `SET LOCAL` inside each transaction.
--
-- The monitoring worker connects as the owner role (`neondb_owner`), which has
-- BYPASSRLS, so it can read and write across tenants.
--
-- Policies are written out explicitly rather than generated in a DO block:
-- this file is security-critical, so every statement should be reviewable.
-- =============================================================================

create schema if not exists sitewatch;

-- Returns the caller's user id, or NULL when no identity is pinned.
-- NULL makes every ownership comparison false, which fails closed.
create or replace function sitewatch.current_user_id()
returns text
language sql
stable
as $$
  select nullif(current_setting('app.user_id', true), '')
$$;

grant usage on schema sitewatch to sitewatch_app;

-- -----------------------------------------------------------------------------
-- Enable (and force) RLS. FORCE makes the policies apply to the table owner
-- as well, so a misconfigured connection cannot silently bypass them.
-- -----------------------------------------------------------------------------

alter table profiles enable row level security;
alter table profiles force row level security;

alter table websites enable row level security;
alter table websites force row level security;

alter table monitoring_configs enable row level security;
alter table monitoring_configs force row level security;

alter table monitoring_checks enable row level security;
alter table monitoring_checks force row level security;

alter table incidents enable row level security;
alter table incidents force row level security;

alter table notifications enable row level security;
alter table notifications force row level security;

alter table notification_preferences enable row level security;
alter table notification_preferences force row level security;

alter table subscriptions enable row level security;
alter table subscriptions force row level security;

alter table usage_records enable row level security;
alter table usage_records force row level security;

alter table audit_logs enable row level security;
alter table audit_logs force row level security;

-- -----------------------------------------------------------------------------
-- Directly user-owned tables. One `for all` policy per table covers select,
-- insert, update and delete: USING gates reads and deletes, WITH CHECK gates
-- writes so a row can never be re-pointed at a different owner.
-- -----------------------------------------------------------------------------

create policy profiles_owner on profiles
  for all
  using (id = sitewatch.current_user_id())
  with check (id = sitewatch.current_user_id());

create policy websites_owner on websites
  for all
  using (user_id = sitewatch.current_user_id())
  with check (user_id = sitewatch.current_user_id());

create policy notification_preferences_owner on notification_preferences
  for all
  using (user_id = sitewatch.current_user_id())
  with check (user_id = sitewatch.current_user_id());

create policy subscriptions_owner on subscriptions
  for all
  using (user_id = sitewatch.current_user_id())
  with check (user_id = sitewatch.current_user_id());

create policy usage_records_owner on usage_records
  for all
  using (user_id = sitewatch.current_user_id())
  with check (user_id = sitewatch.current_user_id());

create policy notifications_owner on notifications
  for all
  using (user_id = sitewatch.current_user_id())
  with check (user_id = sitewatch.current_user_id());

create policy audit_logs_owner on audit_logs
  for all
  using (user_id = sitewatch.current_user_id())
  with check (user_id = sitewatch.current_user_id());

-- -----------------------------------------------------------------------------
-- Child tables: ownership is inherited from the parent website. The `websites`
-- table has its own RLS policy, so the sub-select is filtered by it too.
-- -----------------------------------------------------------------------------

create policy monitoring_configs_owner on monitoring_configs
  for all
  using (exists (
    select 1 from websites w
    where w.id = monitoring_configs.website_id
      and w.user_id = sitewatch.current_user_id()
  ))
  with check (exists (
    select 1 from websites w
    where w.id = monitoring_configs.website_id
      and w.user_id = sitewatch.current_user_id()
  ));

create policy monitoring_checks_owner on monitoring_checks
  for all
  using (exists (
    select 1 from websites w
    where w.id = monitoring_checks.website_id
      and w.user_id = sitewatch.current_user_id()
  ))
  with check (exists (
    select 1 from websites w
    where w.id = monitoring_checks.website_id
      and w.user_id = sitewatch.current_user_id()
  ));

create policy incidents_owner on incidents
  for all
  using (exists (
    select 1 from websites w
    where w.id = incidents.website_id
      and w.user_id = sitewatch.current_user_id()
  ))
  with check (exists (
    select 1 from websites w
    where w.id = incidents.website_id
      and w.user_id = sitewatch.current_user_id()
  ));

-- -----------------------------------------------------------------------------
-- Least-privilege grants.
--
-- The application role may read and write rows, but it may not create or drop
-- schema objects. Tables created by the owner in the future are granted
-- automatically by the default privileges below.
-- -----------------------------------------------------------------------------

grant select, insert, update, delete on all tables in schema public to sitewatch_app;

alter default privileges for role neondb_owner in schema public
  grant select, insert, update, delete on tables to sitewatch_app;

revoke all on schema public from public;
grant usage on schema public to sitewatch_app;
