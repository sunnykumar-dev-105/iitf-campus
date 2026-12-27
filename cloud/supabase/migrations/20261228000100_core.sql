-- IITF Campus cloud edition: core tenancy, roles, capabilities, campus spaces, audit.
-- Every table has RLS enabled. Table privileges are granted explicitly; Supabase's
-- default "grant all to anon/authenticated" is revoked at the end of each migration.
-- Workflow state changes go through SECURITY DEFINER functions, never direct UPDATEs.

create schema if not exists app;
grant usage on schema app to authenticated;

-- ---------------------------------------------------------------------------
-- Organisations and membership
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 200),
  kind text not null default 'college' check (kind in ('school', 'college', 'university', 'research')),
  state text not null default '' check (char_length(state) <= 80),
  is_demo boolean not null default false,
  evidence_quota int not null default 2000 check (evidence_quota between 0 and 20000),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table app.roles (
  role text primary key,
  label text not null,
  description text not null
);
insert into app.roles values
  ('admin', 'Administrator', 'Runs the institution''s workspace: people, campus model, approvals.'),
  ('facility_manager', 'Facility manager', 'Owns maintenance, assets, evidence confirmation and plans.'),
  ('facility_staff', 'Facility staff', 'Works orders, records readings and evidence in the field.'),
  ('teacher', 'Teacher', 'Books learning spaces, runs student missions, reviews submissions.'),
  ('student', 'Student', 'Reports problems, joins missions, builds a sustainability portfolio.'),
  ('finance', 'Finance officer', 'Holds budgets and approves funded plans.'),
  ('verifier', 'Independent verifier', 'Verifies evidence, resolutions and completed projects.'),
  ('researcher', 'Researcher', 'Runs experiments and scenarios; read access to the campus model.');

create table app.role_capabilities (
  role text not null references app.roles(role),
  capability text not null,
  primary key (role, capability)
);
insert into app.role_capabilities (role, capability)
select r, c from (values
  ('admin', array['org.manage','member.manage','site.manage','service.manage','issue.assign','issue.verify','evidence.upload','evidence.confirm','plan.create','plan.approve','budget.manage','project.manage','project.verify','mission.manage','space.book','audit.read','research.run']),
  ('facility_manager', array['site.manage','service.manage','issue.assign','issue.resolve','issue.verify','evidence.upload','evidence.confirm','plan.create','project.manage','space.book','research.run']),
  ('facility_staff', array['issue.resolve','evidence.upload','evidence.confirm','project.complete']),
  ('teacher', array['mission.manage','space.book','evidence.upload']),
  ('student', array['mission.join','evidence.upload']),
  ('finance', array['plan.approve','budget.manage','audit.read']),
  ('verifier', array['issue.verify','evidence.verify','project.verify','audit.read']),
  ('researcher', array['plan.create','research.run'])
) as t(r, caps), unnest(caps) as c;

create table public.memberships (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  roles text[] not null default '{student}',
  display_name text not null default '' check (char_length(display_name) <= 120),
  active boolean not null default true,
  joined_at timestamptz not null default now(),
  primary key (org_id, user_id),
  check (cardinality(roles) between 1 and 4)
);
create index memberships_user on public.memberships(user_id) where active;

create or replace function app.check_roles() returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from unnest(new.roles) r where r not in (select role from app.roles)) then
    raise exception 'unknown role in %', new.roles using errcode = '22023';
  end if;
  return new;
end $$;
create trigger memberships_roles before insert or update on public.memberships
  for each row execute function app.check_roles();

-- ---------------------------------------------------------------------------
-- Helper predicates used by RLS. SECURITY DEFINER so policies can read
-- memberships without recursive RLS; search_path is empty to avoid hijacking.
-- Anonymous Supabase sessions are never members of anything.
-- ---------------------------------------------------------------------------
create or replace function app.is_anonymous() returns boolean language sql stable set search_path = '' as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$$;

create or replace function app.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.is_anonymous() and exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid() and m.active)
$$;

create or replace function app.can(p_org uuid, p_cap text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.is_anonymous() and exists (
    select 1 from public.memberships m
    join app.role_capabilities rc on rc.role = any (m.roles)
    where m.org_id = p_org and m.user_id = auth.uid() and m.active and rc.capability = p_cap)
$$;

create or replace function app.require(p_org uuid, p_cap text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'sign-in required' using errcode = '28000';
  end if;
  if not app.can(p_org, p_cap) then
    raise exception 'permission denied: % required', p_cap using errcode = '42501';
  end if;
end $$;

grant execute on function app.is_anonymous(), app.is_member(uuid), app.can(uuid, text), app.require(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Campus model: campus > zone > building > floor > space. Geometry is in the
-- campus plan's own coordinate system (0..1000 x 0..700), not GPS.
-- ---------------------------------------------------------------------------
create table public.sites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  parent_id uuid references public.sites(id) on delete cascade,
  kind text not null check (kind in ('campus','zone','building','floor','classroom','lab','library','office','hostel','canteen','toilet','outdoor','plant','other')),
  name text not null check (char_length(name) between 1 and 200),
  code text not null check (code ~ '^[A-Za-z0-9._-]{1,40}$'),
  path text not null default '',
  geom jsonb not null default '{}'::jsonb,
  capacity int check (capacity is null or capacity between 0 and 100000),
  area_m2 numeric(12,2) check (area_m2 is null or area_m2 >= 0),
  accessible boolean,
  bookable boolean not null default false,
  essential boolean not null default false,
  attrs jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, code)
);
create index sites_org_path on public.sites(org_id, path text_pattern_ops);

create or replace function app.site_path() returns trigger language plpgsql set search_path = '' as $$
declare parent_path text; parent_org uuid;
begin
  if new.parent_id is null then
    new.path := new.code || '/';
  else
    select s.path, s.org_id into parent_path, parent_org from public.sites s where s.id = new.parent_id;
    if parent_org is distinct from new.org_id then
      raise exception 'parent site belongs to another organisation' using errcode = '42501';
    end if;
    if position(('/' || new.code || '/') in ('/' || parent_path)) > 0 then
      raise exception 'site hierarchy cycle' using errcode = '22023';
    end if;
    new.path := parent_path || new.code || '/';
  end if;
  return new;
end $$;
create trigger sites_path before insert or update of parent_id, code on public.sites
  for each row execute function app.site_path();

-- ---------------------------------------------------------------------------
-- Audit log (append-only; written by triggers and workflow functions)
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  actor uuid,
  action text not null,
  object_type text not null,
  object_id text not null,
  summary text not null default '',
  data jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index audit_org_at on public.audit_log(org_id, at desc);

create or replace function app.audit(p_org uuid, p_action text, p_type text, p_id text, p_summary text, p_data jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log(org_id, actor, action, object_type, object_id, summary, data)
  values (p_org, auth.uid(), p_action, p_type, p_id, left(p_summary, 300), coalesce(p_data, '{}'::jsonb))
$$;

create or replace function app.audit_row() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  perform app.audit(r.org_id, lower(tg_op), tg_table_name, r.id::text, tg_table_name || ' ' || lower(tg_op));
  return null;
end $$;
create trigger sites_audit after insert or update or delete on public.sites for each row execute function app.audit_row();

-- ---------------------------------------------------------------------------
-- Invitations: an admin invites an e-mail address; the invited user accepts
-- with the token while signed in with that same address.
-- ---------------------------------------------------------------------------
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  roles text[] not null check (cardinality(roles) between 1 and 4),
  token_hash text not null unique,
  invited_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  revoked boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- RPC: organisations, invitations, membership administration
-- ---------------------------------------------------------------------------
create or replace function public.create_organization(p_name text, p_kind text default 'college', p_display_name text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_count int;
begin
  if auth.uid() is null or app.is_anonymous() then
    raise exception 'a signed-in account is required' using errcode = '28000';
  end if;
  select count(*) into v_count from public.organizations where created_by = auth.uid() and created_at > now() - interval '1 day';
  if v_count >= 3 then
    raise exception 'organisation creation limit reached for today' using errcode = '54000';
  end if;
  insert into public.organizations(name, kind, created_by) values (trim(p_name), p_kind, auth.uid()) returning id into v_org;
  insert into public.memberships(org_id, user_id, roles, display_name) values (v_org, auth.uid(), '{admin}', left(coalesce(p_display_name, ''), 120));
  perform app.audit(v_org, 'org.create', 'organization', v_org::text, 'Workspace created');
  return v_org;
end $$;

create or replace function public.create_invitation(p_org uuid, p_email text, p_roles text[])
returns text language plpgsql security definer set search_path = '' as $$
declare v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  perform app.require(p_org, 'member.manage');
  if exists (select 1 from unnest(p_roles) r where r not in (select role from app.roles)) then
    raise exception 'unknown role' using errcode = '22023';
  end if;
  if (select count(*) from public.invitations where org_id = p_org and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'invitation rate limit reached' using errcode = '54000';
  end if;
  insert into public.invitations(org_id, email, roles, token_hash, invited_by)
  values (p_org, lower(trim(p_email)), p_roles, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), auth.uid());
  perform app.audit(p_org, 'invite.create', 'invitation', lower(trim(p_email)), 'Invitation created', jsonb_build_object('roles', p_roles));
  return v_token;
end $$;

create or replace function public.accept_invitation(p_token text, p_display_name text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare inv public.invitations;
begin
  if auth.uid() is null or app.is_anonymous() then
    raise exception 'a signed-in account is required' using errcode = '28000';
  end if;
  select * into inv from public.invitations
   where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') for update;
  if not found or inv.revoked or inv.accepted_at is not null or inv.expires_at < now() then
    raise exception 'invitation is not valid' using errcode = '22023';
  end if;
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> inv.email then
    raise exception 'invitation was issued to a different e-mail address' using errcode = '42501';
  end if;
  insert into public.memberships(org_id, user_id, roles, display_name)
  values (inv.org_id, auth.uid(), inv.roles, left(coalesce(p_display_name, ''), 120))
  on conflict (org_id, user_id) do update set roles = excluded.roles, active = true;
  update public.invitations set accepted_at = now() where id = inv.id;
  perform app.audit(inv.org_id, 'invite.accept', 'invitation', inv.id::text, 'Invitation accepted');
  return inv.org_id;
end $$;

create or replace function public.set_member_roles(p_org uuid, p_user uuid, p_roles text[], p_active boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require(p_org, 'member.manage');
  if p_user = auth.uid() and not ('admin' = any (p_roles) and p_active) then
    raise exception 'you cannot remove your own administrator role' using errcode = '42501';
  end if;
  update public.memberships set roles = p_roles, active = p_active where org_id = p_org and user_id = p_user;
  if not found then raise exception 'member not found' using errcode = 'P0002'; end if;
  perform app.audit(p_org, 'member.roles', 'membership', p_user::text, 'Roles changed', jsonb_build_object('roles', p_roles, 'active', p_active));
end $$;

-- ---------------------------------------------------------------------------
-- Privileges and policies
-- ---------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.sites enable row level security;
alter table public.audit_log enable row level security;
alter table public.invitations enable row level security;

revoke all on public.organizations, public.memberships, public.sites, public.audit_log, public.invitations from anon, authenticated;
grant select on public.organizations, public.memberships, public.audit_log, public.invitations to authenticated;
grant select, insert, update on public.sites to authenticated;

create policy org_read on public.organizations for select to authenticated using (app.is_member(id));
create policy member_read on public.memberships for select to authenticated using (app.is_member(org_id));
create policy site_read on public.sites for select to authenticated using (app.is_member(org_id));
create policy site_insert on public.sites for insert to authenticated with check (app.can(org_id, 'site.manage'));
create policy site_update on public.sites for update to authenticated using (app.can(org_id, 'site.manage')) with check (app.can(org_id, 'site.manage'));
create policy audit_read on public.audit_log for select to authenticated using (app.can(org_id, 'audit.read'));
create policy invite_read on public.invitations for select to authenticated using (app.can(org_id, 'member.manage'));

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on function public.create_organization(text, text, text), public.create_invitation(uuid, text, text[]),
  public.accept_invitation(text, text), public.set_member_roles(uuid, uuid, text[], boolean) to authenticated;
grant execute on function app.is_anonymous(), app.is_member(uuid), app.can(uuid, text), app.require(uuid, text) to authenticated;
