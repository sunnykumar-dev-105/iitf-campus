// Mutation check: each entry weakens one protection on purpose. The RLS suite must
// fail for every one of them; a mutation that survives means a missing test.
import { spawnSync } from 'node:child_process';

const MUTATIONS = {
  'issues directly updatable': 'grant update on public.issues to authenticated; create policy m on public.issues for update to authenticated using (true);',
  'cross-organisation site insert': 'drop policy site_insert on public.sites; create policy site_insert on public.sites for insert to authenticated with check (true);',
  'evidence visible to every member': 'drop policy evidence_read on public.evidence; create policy evidence_read on public.evidence for select to authenticated using (app.is_member(org_id));',
  'capabilities ignored': "create or replace function app.can(p_org uuid, p_cap text) returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid()) $$;",
  'anonymous role reads organisations': 'grant select on public.organizations to anon; create policy m on public.organizations for select to anon using (true);',
  'storage readable across organisations': "drop policy evidence_download on storage.objects; create policy evidence_download on storage.objects for select to authenticated using (bucket_id = 'evidence');",
  'budget reservation check removed': "create or replace function app.budget_guard() returns trigger language plpgsql as $$ begin return new; end $$;",
};

let survived = 0;
for (const [name, sql] of Object.entries(MUTATIONS)) {
  const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', 'supabase/tests/security.test.mjs', 'supabase/tests/workflows.test.mjs'],
    { env: { ...process.env, MUTATE_SQL: sql }, encoding: 'utf8' });
  const caught = r.status !== 0;
  if (!caught) survived++;
  console.log(`${caught ? 'caught  ' : 'SURVIVED'}  ${name}`);
}
if (survived) { console.error(`${survived} mutation(s) survived`); process.exit(1); }
console.log('all mutations caught');
