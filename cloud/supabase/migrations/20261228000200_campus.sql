-- IITF Campus cloud edition: learning spaces, mission protection, Campus Care,
-- evidence, readings, student missions. Client-generated UUIDs make offline
-- retries idempotent (insert ... on conflict (id) do nothing).

-- ---------------------------------------------------------------------------
-- Learning-space availability (classrooms, labs, library)
-- ---------------------------------------------------------------------------
create table public.space_bookings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  purpose text not null check (char_length(purpose) between 2 and 200),
  kind text not null default 'teaching' check (kind in ('teaching', 'exam', 'lab', 'event', 'maintenance', 'closure')),
  booked_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at - starts_at <= interval '12 hours')
);
create index bookings_site_time on public.space_bookings(site_id, starts_at);

create or replace function app.booking_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.sites;
begin
  if new.ends_at <= new.starts_at or new.ends_at - new.starts_at > interval '12 hours' then
    raise exception 'a booking must end after it starts and last at most 12 hours' using errcode = '22023';
  end if;
  select * into s from public.sites where id = new.site_id;
  if s.org_id is distinct from new.org_id then raise exception 'space belongs to another organisation' using errcode = '42501'; end if;
  if not s.bookable then raise exception 'this space is not bookable' using errcode = '22023'; end if;
  if new.kind in ('maintenance', 'closure') and not app.can(new.org_id, 'site.manage') then
    raise exception 'only facility management can close a space' using errcode = '42501';
  end if;
  new.booked_by := auth.uid();
  perform pg_advisory_xact_lock(hashtext(new.site_id::text));
  if exists (select 1 from public.space_bookings b where b.site_id = new.site_id and b.id <> new.id
             and tstzrange(b.starts_at, b.ends_at) && tstzrange(new.starts_at, new.ends_at)) then
    raise exception 'the space is already booked for part of that time' using errcode = '23P01';
  end if;
  return new;
end $$;
create trigger bookings_guard before insert on public.space_bookings for each row execute function app.booking_guard();

-- ---------------------------------------------------------------------------
-- Educational mission protection: services that plans and closures must not break
-- ---------------------------------------------------------------------------
create table public.service_requirements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  site_id uuid references public.sites(id) on delete set null,
  category text not null check (category in ('teaching', 'laboratory', 'library', 'accessibility', 'water', 'sanitation', 'safety', 'power')),
  name text not null check (char_length(name) between 2 and 200),
  metric text not null check (char_length(metric) between 2 and 120),
  unit text not null default '',
  baseline numeric(14,3),
  floor numeric(14,3) not null,
  current_value numeric(14,3),
  protected boolean not null default true,
  source text not null default '' check (char_length(source) <= 300),
  checked_at date,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Evidence (files live in the private "evidence" bucket under <org>/<id>/<name>)
-- ---------------------------------------------------------------------------
create table public.evidence (
  id uuid primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  site_id uuid references public.sites(id) on delete set null,
  kind text not null check (kind in ('bill', 'photo', 'meter', 'document', 'certificate')),
  storage_path text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  bytes int not null check (bytes between 1 and 5242880),
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  status text not null default 'uploaded' check (status in ('uploaded', 'confirmed', 'verified', 'rejected')),
  ocr jsonb not null default '{}'::jsonb,
  fields jsonb not null default '{}'::jsonb,
  note text not null default '' check (char_length(note) <= 1000),
  submitted_by uuid not null default auth.uid() references auth.users(id),
  confirmed_by uuid references auth.users(id),
  confirmed_at timestamptz,
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, sha256)
);

create or replace function app.evidence_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_count int; v_recent int; v_quota int;
begin
  new.submitted_by := auth.uid();
  new.status := 'uploaded';
  new.confirmed_by := null; new.confirmed_at := null; new.verified_by := null; new.verified_at := null;
  new.fields := '{}'::jsonb;
  new.created_at := now();
  if new.storage_path <> new.org_id::text || '/' || new.id::text || '/' || split_part(new.storage_path, '/', 3)
     or split_part(new.storage_path, '/', 3) !~ '^[A-Za-z0-9._-]{1,100}$' then
    raise exception 'storage path must be <org>/<evidence id>/<file name>' using errcode = '22023';
  end if;
  if new.site_id is not null and not exists (select 1 from public.sites s where s.id = new.site_id and s.org_id = new.org_id) then
    raise exception 'site belongs to another organisation' using errcode = '42501';
  end if;
  select evidence_quota into v_quota from public.organizations where id = new.org_id;
  select count(*) into v_count from public.evidence where org_id = new.org_id;
  if v_count >= v_quota then raise exception 'evidence quota for this workspace is used up' using errcode = '54000'; end if;
  select count(*) into v_recent from public.evidence where submitted_by = auth.uid() and created_at > now() - interval '1 hour';
  if v_recent >= 60 then raise exception 'upload rate limit: 60 files per hour' using errcode = '54000'; end if;
  return new;
end $$;
create trigger evidence_guard before insert on public.evidence for each row execute function app.evidence_guard();
create trigger evidence_audit after insert on public.evidence for each row execute function app.audit_row();

-- ---------------------------------------------------------------------------
-- Meter readings. Missing is not zero: value is null when quality = 'unavailable'.
-- ---------------------------------------------------------------------------
create table public.readings (
  id uuid primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  resource text not null check (resource in ('electricity_kwh', 'water_kl', 'diesel_l', 'lpg_kg', 'solar_kwh', 'waste_kg')),
  period_start date not null,
  period_end date not null,
  value numeric(14,3),
  quality text not null default 'measured' check (quality in ('measured', 'estimated', 'unavailable')),
  cost_inr numeric(14,2) check (cost_inr is null or cost_inr >= 0),
  evidence_id uuid references public.evidence(id) on delete set null,
  status text not null default 'submitted' check (status in ('submitted', 'verified', 'rejected')),
  submitted_by uuid not null default auth.uid() references auth.users(id),
  verified_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (period_end >= period_start and period_end - period_start <= 92),
  check ((quality = 'unavailable') = (value is null)),
  check (value is null or value >= 0)
);
create unique index readings_one_per_period on public.readings(site_id, resource, period_start) where status <> 'rejected';

create or replace function app.reading_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.submitted_by := auth.uid(); new.status := 'submitted'; new.verified_by := null;
  if not exists (select 1 from public.sites s where s.id = new.site_id and s.org_id = new.org_id) then
    raise exception 'site belongs to another organisation' using errcode = '42501';
  end if;
  if new.evidence_id is not null and not exists (select 1 from public.evidence e where e.id = new.evidence_id and e.org_id = new.org_id) then
    raise exception 'evidence belongs to another organisation or has not synced yet' using errcode = '23503';
  end if;
  return new;
end $$;
create trigger readings_guard before insert on public.readings for each row execute function app.reading_guard();

-- ---------------------------------------------------------------------------
-- Campus Care: issues with assignment, resolution and independent verification
-- ---------------------------------------------------------------------------
create table public.issues (
  id uuid primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  category text not null check (category in ('electrical', 'water', 'sanitation', 'accessibility', 'safety', 'furniture', 'cleanliness', 'waste', 'other')),
  title text not null check (char_length(title) between 3 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'reported' check (status in ('reported', 'assigned', 'resolved', 'verified', 'reopened', 'closed')),
  confidential boolean not null default false,
  photo_id uuid references public.evidence(id) on delete set null,
  reporter uuid not null default auth.uid() references auth.users(id),
  assignee uuid references auth.users(id),
  due_at timestamptz,
  resolution_note text not null default '',
  resolved_by uuid references auth.users(id),
  resolved_at timestamptz,
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create index issues_org_status on public.issues(org_id, status);

create table public.issue_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  issue_id uuid not null references public.issues(id) on delete cascade,
  actor uuid,
  kind text not null,
  note text not null default '',
  at timestamptz not null default now()
);

create or replace function app.issue_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_recent int;
begin
  new.reporter := auth.uid(); new.status := 'reported'; new.assignee := null; new.resolved_by := null;
  new.resolved_at := null; new.verified_by := null; new.verified_at := null; new.resolution_note := '';
  new.created_at := now();
  new.due_at := now() + case new.priority when 'urgent' then interval '4 hours' when 'high' then interval '24 hours'
                                          when 'normal' then interval '72 hours' else interval '7 days' end;
  if not exists (select 1 from public.sites s where s.id = new.site_id and s.org_id = new.org_id) then
    raise exception 'place belongs to another organisation' using errcode = '42501';
  end if;
  if new.photo_id is not null and not exists (select 1 from public.evidence e where e.id = new.photo_id and e.org_id = new.org_id) then
    raise exception 'photo has not synced yet' using errcode = '23503';
  end if;
  select count(*) into v_recent from public.issues where reporter = auth.uid() and created_at > now() - interval '1 hour';
  if v_recent >= 30 then raise exception 'report rate limit: 30 per hour' using errcode = '54000'; end if;
  return new;
end $$;
create trigger issues_guard before insert on public.issues for each row execute function app.issue_guard();

create or replace function app.issue_created() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.issue_events(org_id, issue_id, actor, kind) values (new.org_id, new.id, auth.uid(), 'reported');
  return null;
end $$;
create trigger issues_created after insert on public.issues for each row execute function app.issue_created();

-- ---------------------------------------------------------------------------
-- Student missions: teacher-led activities, teams, tasks, reviewed submissions
-- ---------------------------------------------------------------------------
create table public.missions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 160),
  brief text not null default '' check (char_length(brief) <= 2000),
  theme text not null check (theme in ('energy', 'water', 'waste', 'biodiversity', 'accessibility', 'awareness')),
  site_id uuid references public.sites(id) on delete set null,
  points int not null default 10 check (points between 0 and 500),
  starts_on date not null default current_date,
  ends_on date not null,
  max_team_size int not null default 5 check (max_team_size between 1 and 12),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create table public.teams (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  mission_id uuid not null references public.missions(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  unique (mission_id, name)
);
create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 160),
  status text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  assignee uuid references auth.users(id),
  due_on date,
  created_at timestamptz not null default now()
);
create table public.submissions (
  id uuid primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  summary text not null check (char_length(summary) between 10 and 2000),
  evidence_id uuid references public.evidence(id) on delete set null,
  measured_value numeric(14,3),
  measured_unit text not null default '',
  status text not null default 'submitted' check (status in ('submitted', 'accepted', 'returned')),
  submitted_by uuid not null default auth.uid() references auth.users(id),
  reviewed_by uuid references auth.users(id),
  feedback text not null default '',
  awarded_points int,
  created_at timestamptz not null default now()
);

create or replace function app.is_team_member(p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_members where team_id = p_team and user_id = auth.uid())
$$;
grant execute on function app.is_team_member(uuid) to authenticated;

create or replace function app.submission_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.submitted_by := auth.uid(); new.status := 'submitted'; new.reviewed_by := null; new.feedback := ''; new.awarded_points := null;
  if not exists (select 1 from public.teams t where t.id = new.team_id and t.org_id = new.org_id) then
    raise exception 'team belongs to another organisation' using errcode = '42501';
  end if;
  if new.evidence_id is not null and not exists (select 1 from public.evidence e where e.id = new.evidence_id and e.org_id = new.org_id) then
    raise exception 'photo has not synced yet' using errcode = '23503';
  end if;
  return new;
end $$;
create trigger submissions_guard before insert on public.submissions for each row execute function app.submission_guard();

-- ---------------------------------------------------------------------------
-- Workflow functions
-- ---------------------------------------------------------------------------
create or replace function public.assign_issue(p_issue uuid, p_assignee uuid, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare i public.issues;
begin
  select * into i from public.issues where id = p_issue for update;
  if not found then raise exception 'issue not found' using errcode = 'P0002'; end if;
  perform app.require(i.org_id, 'issue.assign');
  if not exists (select 1 from public.memberships m join app.role_capabilities rc on rc.role = any (m.roles)
                 where m.org_id = i.org_id and m.user_id = p_assignee and m.active and rc.capability = 'issue.resolve') then
    raise exception 'assignee cannot resolve issues' using errcode = '22023';
  end if;
  if i.status not in ('reported', 'assigned', 'reopened') then raise exception 'issue is %', i.status using errcode = '22023'; end if;
  update public.issues set assignee = p_assignee, status = 'assigned' where id = p_issue;
  insert into public.issue_events(org_id, issue_id, actor, kind, note) values (i.org_id, p_issue, auth.uid(), 'assigned', left(p_note, 1000));
end $$;

create or replace function public.resolve_issue(p_issue uuid, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.issues;
begin
  select * into i from public.issues where id = p_issue for update;
  if not found then raise exception 'issue not found' using errcode = 'P0002'; end if;
  perform app.require(i.org_id, 'issue.resolve');
  if i.status not in ('assigned', 'reopened') then raise exception 'only assigned issues can be resolved' using errcode = '22023'; end if;
  if i.assignee is distinct from auth.uid() and not app.can(i.org_id, 'issue.assign') then
    raise exception 'only the assignee can resolve this issue' using errcode = '42501';
  end if;
  if char_length(coalesce(trim(p_note), '')) < 10 then raise exception 'describe what was done (at least 10 characters)' using errcode = '22023'; end if;
  update public.issues set status = 'resolved', resolved_by = auth.uid(), resolved_at = now(), resolution_note = left(p_note, 2000) where id = p_issue;
  insert into public.issue_events(org_id, issue_id, actor, kind, note) values (i.org_id, p_issue, auth.uid(), 'resolved', left(p_note, 1000));
end $$;

create or replace function public.verify_issue(p_issue uuid, p_accept boolean, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare i public.issues;
begin
  select * into i from public.issues where id = p_issue for update;
  if not found then raise exception 'issue not found' using errcode = 'P0002'; end if;
  perform app.require(i.org_id, 'issue.verify');
  if i.status <> 'resolved' then raise exception 'only resolved issues can be verified' using errcode = '22023'; end if;
  if i.resolved_by = auth.uid() then raise exception 'the person who resolved an issue cannot verify it' using errcode = '42501'; end if;
  if p_accept then
    update public.issues set status = 'verified', verified_by = auth.uid(), verified_at = now() where id = p_issue;
  else
    update public.issues set status = 'reopened', resolved_by = null, resolved_at = null where id = p_issue;
  end if;
  insert into public.issue_events(org_id, issue_id, actor, kind, note)
  values (i.org_id, p_issue, auth.uid(), case when p_accept then 'verified' else 'reopened' end, left(p_note, 1000));
end $$;

create or replace function public.confirm_evidence(p_evidence uuid, p_fields jsonb, p_site uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.evidence;
begin
  select * into e from public.evidence where id = p_evidence for update;
  if not found then raise exception 'evidence not found' using errcode = 'P0002'; end if;
  perform app.require(e.org_id, 'evidence.confirm');
  if e.status not in ('uploaded', 'confirmed') then raise exception 'evidence is %', e.status using errcode = '22023'; end if;
  if jsonb_typeof(p_fields) <> 'object' or pg_column_size(p_fields) > 8000 then raise exception 'fields must be a small JSON object' using errcode = '22023'; end if;
  if p_site is not null and not exists (select 1 from public.sites where id = p_site and org_id = e.org_id) then
    raise exception 'site belongs to another organisation' using errcode = '42501';
  end if;
  update public.evidence set fields = p_fields, status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now(),
         site_id = coalesce(p_site, site_id) where id = p_evidence;
  perform app.audit(e.org_id, 'evidence.confirm', 'evidence', p_evidence::text, 'Fields confirmed by a person', jsonb_build_object('fields', p_fields));
end $$;

create or replace function public.verify_evidence(p_evidence uuid, p_accept boolean, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare e public.evidence;
begin
  select * into e from public.evidence where id = p_evidence for update;
  if not found then raise exception 'evidence not found' using errcode = 'P0002'; end if;
  perform app.require(e.org_id, 'evidence.verify');
  if e.status <> 'confirmed' then raise exception 'only confirmed evidence can be verified' using errcode = '22023'; end if;
  if auth.uid() in (e.submitted_by, e.confirmed_by) then
    raise exception 'verification must be independent of the submitter and the confirmer' using errcode = '42501';
  end if;
  update public.evidence set status = case when p_accept then 'verified' else 'rejected' end,
         verified_by = auth.uid(), verified_at = now(), note = left(p_note, 1000) where id = p_evidence;
  update public.readings set status = case when p_accept then 'verified' else 'rejected' end, verified_by = auth.uid()
   where evidence_id = p_evidence and status = 'submitted';
  perform app.audit(e.org_id, case when p_accept then 'evidence.verify' else 'evidence.reject' end, 'evidence', p_evidence::text, left(p_note, 300));
end $$;

create or replace function public.join_team(p_team uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.teams; m public.missions; v_size int;
begin
  select * into t from public.teams where id = p_team;
  if not found then raise exception 'team not found' using errcode = 'P0002'; end if;
  perform app.require(t.org_id, 'mission.join');
  select * into m from public.missions where id = t.mission_id;
  if m.ends_on < current_date then raise exception 'this mission has ended' using errcode = '22023'; end if;
  perform 1 from public.teams where id = p_team for update;
  select count(*) into v_size from public.team_members where team_id = p_team;
  if v_size >= m.max_team_size then raise exception 'team is full' using errcode = '22023'; end if;
  if exists (select 1 from public.team_members tm join public.teams t2 on t2.id = tm.team_id
             where t2.mission_id = t.mission_id and tm.user_id = auth.uid()) then
    raise exception 'you are already in a team for this mission' using errcode = '23505';
  end if;
  insert into public.team_members(team_id, org_id, user_id) values (p_team, t.org_id, auth.uid());
end $$;

create or replace function public.set_task_status(p_task uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare k public.tasks;
begin
  select * into k from public.tasks where id = p_task for update;
  if not found then raise exception 'task not found' using errcode = 'P0002'; end if;
  if not (app.is_team_member(k.team_id) or app.can(k.org_id, 'mission.manage')) then
    raise exception 'only team members can update this task' using errcode = '42501';
  end if;
  if p_status not in ('todo', 'doing', 'done') then raise exception 'invalid status' using errcode = '22023'; end if;
  update public.tasks set status = p_status where id = p_task;
end $$;

create or replace function public.review_submission(p_submission uuid, p_accept boolean, p_feedback text, p_points int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.submissions; v_max int;
begin
  select * into s from public.submissions where id = p_submission for update;
  if not found then raise exception 'submission not found' using errcode = 'P0002'; end if;
  perform app.require(s.org_id, 'mission.manage');
  if s.submitted_by = auth.uid() then raise exception 'you cannot review your own submission' using errcode = '42501'; end if;
  if s.status <> 'submitted' then raise exception 'already reviewed' using errcode = '22023'; end if;
  select m.points into v_max from public.teams t join public.missions m on m.id = t.mission_id where t.id = s.team_id;
  if p_accept and (p_points is null or p_points < 0 or p_points > v_max) then
    raise exception 'points must be between 0 and %', v_max using errcode = '22023';
  end if;
  update public.submissions set status = case when p_accept then 'accepted' else 'returned' end, reviewed_by = auth.uid(),
         feedback = left(coalesce(p_feedback, ''), 1000), awarded_points = case when p_accept then p_points end
   where id = p_submission;
end $$;

-- ---------------------------------------------------------------------------
-- Privileges and policies
-- ---------------------------------------------------------------------------
alter table public.space_bookings enable row level security;
alter table public.service_requirements enable row level security;
alter table public.evidence enable row level security;
alter table public.readings enable row level security;
alter table public.issues enable row level security;
alter table public.issue_events enable row level security;
alter table public.missions enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.tasks enable row level security;
alter table public.submissions enable row level security;

revoke all on public.space_bookings, public.service_requirements, public.evidence, public.readings, public.issues,
  public.issue_events, public.missions, public.teams, public.team_members, public.tasks, public.submissions from anon, authenticated;

grant select, insert, delete on public.space_bookings to authenticated;
grant select, insert, update on public.service_requirements to authenticated;
grant select, insert on public.evidence, public.readings, public.issues, public.submissions to authenticated;
grant select on public.issue_events, public.team_members to authenticated;
grant select, insert on public.missions, public.teams, public.tasks to authenticated;

create policy bookings_read on public.space_bookings for select to authenticated using (app.is_member(org_id));
create policy bookings_insert on public.space_bookings for insert to authenticated with check (app.can(org_id, 'space.book'));
create policy bookings_delete on public.space_bookings for delete to authenticated
  using (booked_by = auth.uid() or app.can(org_id, 'site.manage'));

create policy services_read on public.service_requirements for select to authenticated using (app.is_member(org_id));
create policy services_write on public.service_requirements for insert to authenticated with check (app.can(org_id, 'service.manage'));
create policy services_update on public.service_requirements for update to authenticated
  using (app.can(org_id, 'service.manage')) with check (app.can(org_id, 'service.manage'));

-- Students see their own evidence; staff roles see the workspace's evidence.
create policy evidence_read on public.evidence for select to authenticated using (
  app.is_member(org_id) and (submitted_by = auth.uid() or app.can(org_id, 'evidence.confirm')
    or app.can(org_id, 'evidence.verify') or app.can(org_id, 'mission.manage')));
create policy evidence_insert on public.evidence for insert to authenticated with check (app.can(org_id, 'evidence.upload'));

create policy readings_read on public.readings for select to authenticated using (app.is_member(org_id));
create policy readings_insert on public.readings for insert to authenticated with check (app.can(org_id, 'evidence.confirm'));

-- Confidential reports hide the reporter from everyone except management (see view below).
create policy issues_read on public.issues for select to authenticated using (app.is_member(org_id));
create policy issues_insert on public.issues for insert to authenticated with check (app.is_member(org_id));
create policy issue_events_read on public.issue_events for select to authenticated using (app.is_member(org_id));

create policy missions_read on public.missions for select to authenticated using (app.is_member(org_id));
create policy missions_insert on public.missions for insert to authenticated with check (app.can(org_id, 'mission.manage') and created_by = auth.uid());
create policy teams_read on public.teams for select to authenticated using (app.is_member(org_id));
create policy teams_insert on public.teams for insert to authenticated with check (
  (app.can(org_id, 'mission.manage') or app.can(org_id, 'mission.join')) and created_by = auth.uid()
  and exists (select 1 from public.missions m where m.id = mission_id and m.org_id = teams.org_id));
create policy team_members_read on public.team_members for select to authenticated using (app.is_member(org_id));
create policy tasks_read on public.tasks for select to authenticated using (app.is_member(org_id));
create policy tasks_insert on public.tasks for insert to authenticated with check (
  (app.is_team_member(team_id) or app.can(org_id, 'mission.manage'))
  and exists (select 1 from public.teams t where t.id = team_id and t.org_id = tasks.org_id));
create policy submissions_read on public.submissions for select to authenticated using (
  app.is_member(org_id) and (app.is_team_member(team_id) or app.can(org_id, 'mission.manage')));
create policy submissions_insert on public.submissions for insert to authenticated with check (app.is_team_member(team_id));

-- Issues as shown to members: reporter hidden on confidential reports. The view runs
-- with its owner's rights (so members cannot read issues.reporter directly) and
-- therefore filters by membership explicitly.
create view public.issue_board as
select i.id, i.org_id, i.site_id, i.category, i.title, i.description, i.priority, i.status, i.confidential, i.photo_id,
       case when i.confidential and i.reporter <> auth.uid() and not app.can(i.org_id, 'issue.assign') then null else i.reporter end as reporter,
       i.assignee, i.due_at, i.resolution_note, i.resolved_by, i.resolved_at, i.verified_by, i.verified_at, i.created_at,
       (i.status in ('reported', 'assigned', 'reopened') and i.due_at < now()) as overdue
  from public.issues i
 where app.is_member(i.org_id);
grant select on public.issue_board to authenticated;
revoke select on public.issues from authenticated;
grant select (id, org_id, site_id, category, title, status, created_at) on public.issues to authenticated;

-- ---------------------------------------------------------------------------
-- Private evidence bucket and storage policies (path: <org>/<evidence id>/<file>)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function app.storage_org(p_name text) returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return (storage.foldername(p_name))[1]::uuid;
exception when others then
  return null;
end $$;
grant execute on function app.storage_org(text) to authenticated;

create policy evidence_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'evidence' and app.can(app.storage_org(name), 'evidence.upload')
  and array_length(storage.foldername(name), 1) = 2);
create policy evidence_download on storage.objects for select to authenticated using (
  bucket_id = 'evidence' and exists (
    select 1 from public.evidence e where e.storage_path = storage.objects.name and e.org_id = app.storage_org(storage.objects.name)));

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on function public.assign_issue(uuid, uuid, text), public.resolve_issue(uuid, text), public.verify_issue(uuid, boolean, text),
  public.confirm_evidence(uuid, jsonb, uuid), public.verify_evidence(uuid, boolean, text), public.join_team(uuid),
  public.set_task_status(uuid, text), public.review_submission(uuid, boolean, text, int) to authenticated;
grant execute on function app.is_anonymous(), app.is_member(uuid), app.can(uuid, text), app.require(uuid, text),
  app.is_team_member(uuid), app.storage_org(text) to authenticated;
