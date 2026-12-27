// RLS, privilege and cross-organisation isolation tests (negative tests first).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, rejects, uuid } from './harness.mjs';
import { campus, evidenceRow } from './fixtures.mjs';

let t, A, B;
before(async () => { t = await freshDb(); A = await campus(t, 'A'); B = await campus(t, 'B'); });
after(async () => { await t.close(); });

const TABLES = ['organizations', 'memberships', 'sites', 'audit_log', 'invitations', 'space_bookings', 'service_requirements', 'evidence',
  'readings', 'issue_events', 'missions', 'teams', 'team_members', 'tasks', 'submissions', 'candidates', 'scenarios', 'budgets', 'plans',
  'budget_reservations', 'projects', 'issue_board'];

test('every public table has row-level security enabled', async () => {
  const rows = await t.admin(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                               where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
  assert.deepEqual(rows, []);
});

test('the anonymous API role cannot read any table or call any function', async () => {
  for (const tbl of TABLES) await rejects(t.q(null, `select * from public.${tbl} limit 1`), /permission denied/);
  await rejects(t.q(null, `select public.create_organization('x')`), /permission denied/);
  await rejects(t.q(null, `select public.submit_plan($1, '{}', '', 'x', 'optimal', 0)`, [uuid()]), /permission denied/);
  await rejects(t.q(null, `insert into public.issues(id, org_id, site_id, category, title) values ($1, $2, $3, 'water', 'Leak')`, [uuid(), A.org, A.s.canteen]), /permission denied/);
});

test('anonymous Supabase sign-ins are never members and cannot create workspaces', async () => {
  const anonUser = await t.user('anonymous', { anonymous: true });
  await rejects(t.q(anonUser, `select public.create_organization('Sneaky')`), /signed-in account is required/);
  assert.equal((await t.q(anonUser, 'select * from public.organizations')).length, 0);
});

test('members of one organisation see nothing of another', async () => {
  await t.q(A.u.student, `insert into public.issues(id, org_id, site_id, category, title) values ($1, $2, $3, 'water', 'Tap leaking in canteen')`, [uuid(), A.org, A.s.canteen]);
  const evA = await evidenceRow(t, A.u.staff, A.org);
  for (const tbl of ['organizations', 'memberships', 'sites', 'issue_board', 'evidence', 'issue_events']) {
    const rows = await t.q(B.u.admin, `select org_id from public.${tbl === 'organizations' ? `${tbl} o cross join lateral (select o.id as org_id) x` : tbl}`);
    assert.ok(rows.every((r) => r.org_id === B.org), `${tbl} leaked rows from another organisation`);
  }
  assert.equal((await t.q(B.u.admin, `select * from storage.objects where name = $1`, [evA.path])).length, 0, 'storage object visible across organisations');
});

test('nobody can write into another organisation', async () => {
  await rejects(t.q(B.u.admin, `insert into public.sites(org_id, kind, name, code) values ($1, 'building', 'Intruder', 'INTR')`, [A.org]), /row-level security/);
  await rejects(t.q(B.u.student, `insert into public.issues(id, org_id, site_id, category, title) values ($1, $2, $3, 'water', 'Cross-org report')`, [uuid(), A.org, A.s.canteen]), /row-level security/);
  // A site in my organisation cannot hang under another organisation's site.
  await rejects(t.q(B.u.admin, `insert into public.sites(org_id, parent_id, kind, name, code) values ($1, $2, 'building', 'Graft', 'GRAFT')`, [B.org, A.s.campus]), /another organisation/);
  // Reporting in my organisation against another organisation's place.
  await rejects(t.q(B.u.student, `insert into public.issues(id, org_id, site_id, category, title) values ($1, $2, $3, 'water', 'Wrong place')`, [uuid(), B.org, A.s.canteen]), /another organisation/);
  await rejects(t.q(B.u.staff, `insert into storage.objects(bucket_id, name) values ('evidence', $1)`, [`${A.org}/${uuid()}/x.jpg`]), /row-level security/);
  await rejects(t.q(B.u.manager, 'select public.assign_issue($1, $2)', [(await t.admin('select id from public.issues where org_id = $1 limit 1', [A.org]))[0].id, B.u.staff.id]), /permission denied/);
});

test('members cannot change their own roles or memberships directly', async () => {
  await rejects(t.q(A.u.student, `update public.memberships set roles = '{admin}' where user_id = $1`, [A.u.student.id]), /permission denied/);
  await rejects(t.q(A.u.student, `insert into public.memberships(org_id, user_id, roles) values ($1, $2, '{admin}')`, [B.org, A.u.student.id]), /permission denied/);
  await rejects(t.q(A.u.student, 'select public.set_member_roles($1, $2, $3)', [A.org, A.u.student.id, ['admin']]), /member.manage/);
  await rejects(t.q(A.u.admin, 'select public.set_member_roles($1, $2, $3)', [A.org, A.u.admin.id, ['student']]), /own administrator role/);
});

test('workflow columns cannot be updated directly', async () => {
  const id = (await t.admin('select id from public.issues where org_id = $1 limit 1', [A.org]))[0].id;
  await rejects(t.q(A.u.manager, `update public.issues set status = 'verified' where id = $1`, [id]), /permission denied/);
  const ev = await evidenceRow(t, A.u.staff, A.org);
  await rejects(t.q(A.u.staff, `update public.evidence set status = 'verified' where id = $1`, [ev.id]), /permission denied/);
  await rejects(t.q(A.u.finance, `update public.plans set status = 'approved'`), /permission denied/);
  await rejects(t.q(A.u.admin, `delete from public.audit_log`), /permission denied/);
});

test('insert guards overwrite server-controlled fields', async () => {
  const id = uuid();
  await t.q(A.u.student, `insert into public.issues(id, org_id, site_id, category, title, status, verified_by, reporter)
                          values ($1, $2, $3, 'electrical', 'Fan not working', 'verified', $4, $4)`, [id, A.org, A.s.lab, A.u.manager.id]);
  const [row] = await t.admin('select status, verified_by, reporter from public.issues where id = $1', [id]);
  assert.equal(row.status, 'reported');
  assert.equal(row.verified_by, null);
  assert.equal(row.reporter, A.u.student.id);
});

test('invitations are bound to the invited address and single use', async () => {
  const outsider = await t.user('outsider');
  const [{ create_invitation: token }] = await t.q(A.u.admin, 'select public.create_invitation($1, $2, $3)', [A.org, 'someone.else@example.test', ['student']]);
  await rejects(t.q(outsider, 'select public.accept_invitation($1)', [token]), /different e-mail/);
  const [{ create_invitation: tok2 }] = await t.q(A.u.admin, 'select public.create_invitation($1, $2, $3)', [A.org, outsider.email, ['student']]);
  await t.q(outsider, 'select public.accept_invitation($1)', [tok2]);
  await rejects(t.q(outsider, 'select public.accept_invitation($1)', [tok2]), /not valid/);
  await rejects(t.q(A.u.teacher, 'select public.create_invitation($1, $2, $3)', [A.org, 'x@example.test', ['admin']]), /member.manage/);
  await rejects(t.q(A.u.admin, 'select public.create_invitation($1, $2, $3)', [A.org, 'x@example.test', ['superuser']]), /unknown role/);
  const stored = await t.admin('select token_hash from public.invitations where token_hash = $1', [tok2]);
  assert.equal(stored.length, 0, 'raw invitation token must not be stored');
});

test('audit log is readable only by audit roles', async () => {
  assert.ok((await t.q(A.u.finance, 'select * from public.audit_log')).length > 0);
  assert.equal((await t.q(A.u.student, 'select * from public.audit_log')).length, 0);
  assert.equal((await t.q(B.u.finance, 'select * from public.audit_log where org_id = $1', [A.org])).length, 0);
});

test('functions in exposed schemas are SECURITY DEFINER only with a fixed search_path', async () => {
  const rows = await t.admin(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'app') and p.prosecdef and not exists (
      select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`);
  assert.deepEqual(rows, []);
});
