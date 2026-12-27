// Workflow integrity: segregation of duties, idempotent sync, evidence dependencies,
// bookings, missions, server-validated plans and transactional budget reservation.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, rejects, uuid } from './harness.mjs';
import { campus, evidenceRow } from './fixtures.mjs';

let t, A;
before(async () => { t = await freshDb(); A = await campus(t, 'W'); });
after(async () => { await t.close(); });

const report = (user, id, extra = {}) => t.q(user,
  `insert into public.issues(id, org_id, site_id, category, title, confidential, photo_id)
   values ($1, $2, $3, 'water', 'Leaking tap near lab', $4, $5) on conflict (id) do nothing`,
  [id, A.org, A.s.lab, extra.confidential ?? false, extra.photo ?? null]);

test('offline retries of the same report create exactly one issue', async () => {
  const id = uuid();
  for (let i = 0; i < 3; i++) await report(A.u.student, id);
  assert.equal((await t.admin('select count(*)::int as n from public.issues where id = $1', [id]))[0].n, 1);
  assert.equal((await t.admin('select count(*)::int as n from public.issue_events where issue_id = $1', [id]))[0].n, 1);
});

test('a report cannot reference a photo that has not synced', async () => {
  await rejects(report(A.u.student, uuid(), { photo: uuid() }), /not synced/);
  const ev = await evidenceRow(t, A.u.student, A.org);
  await report(A.u.student, uuid(), { photo: ev.id });
});

test('issue lifecycle enforces assignment, resolution and independent verification', async () => {
  const id = uuid();
  await report(A.u.student, id);
  await rejects(t.q(A.u.student, 'select public.assign_issue($1, $2)', [id, A.u.staff.id]), /issue.assign/);
  await rejects(t.q(A.u.manager, 'select public.assign_issue($1, $2)', [id, A.u.student.id]), /cannot resolve/);
  await t.q(A.u.manager, 'select public.assign_issue($1, $2, $3)', [id, A.u.staff.id, 'Please check today']);
  await rejects(t.q(A.u.staff, 'select public.resolve_issue($1, $2)', [id, 'done']), /at least 10/);
  await t.q(A.u.staff, 'select public.resolve_issue($1, $2)', [id, 'Replaced the washer and tested for 10 minutes']);
  await rejects(t.q(A.u.staff, 'select public.verify_issue($1, true)', [id]), /issue.verify/);
  await rejects(t.q(A.u.student, 'select public.verify_issue($1, true)', [id]), /issue.verify/);
  await t.q(A.u.verifier, 'select public.verify_issue($1, false, $2)', [id, 'Still dripping']);
  let [row] = await t.admin('select status, resolved_by from public.issues where id = $1', [id]);
  assert.deepEqual(row, { status: 'reopened', resolved_by: null });
  await t.q(A.u.staff, 'select public.resolve_issue($1, $2)', [id, 'Replaced the whole tap cartridge']);
  await t.q(A.u.verifier, 'select public.verify_issue($1, true, $2)', [id, 'Checked on site']);
  [row] = await t.admin('select status from public.issues where id = $1', [id]);
  assert.equal(row.status, 'verified');
  const kinds = (await t.q(A.u.student, 'select kind from public.issue_events where issue_id = $1 order by id', [id])).map((r) => r.kind);
  assert.deepEqual(kinds, ['reported', 'assigned', 'resolved', 'reopened', 'resolved', 'verified']);
});

test('a resolver who is also a verifier still cannot verify their own resolution', async () => {
  const id = uuid();
  await report(A.u.student, id);
  await t.q(A.u.manager, 'select public.assign_issue($1, $2)', [id, A.u.manager.id]);
  await t.q(A.u.manager, 'select public.resolve_issue($1, $2)', [id, 'Fixed it myself this morning']);
  await rejects(t.q(A.u.manager, 'select public.verify_issue($1, true)', [id]), /cannot verify/);
});

test('confidential reports hide the reporter from other members but not from management', async () => {
  const id = uuid();
  await report(A.u.student, id, { confidential: true });
  const [peer] = await t.q(A.u.student2, 'select reporter from public.issue_board where id = $1', [id]);
  const [self] = await t.q(A.u.student, 'select reporter from public.issue_board where id = $1', [id]);
  const [mgr] = await t.q(A.u.manager, 'select reporter from public.issue_board where id = $1', [id]);
  assert.equal(peer.reporter, null);
  assert.equal(self.reporter, A.u.student.id);
  assert.equal(mgr.reporter, A.u.student.id);
  await rejects(t.q(A.u.student2, 'select reporter from public.issues where id = $1', [id]), /permission denied/);
});

test('evidence: path binding, privacy, duplicates, and independent verification', async () => {
  const bad = uuid();
  await rejects(t.q(A.u.staff, `insert into public.evidence(id, org_id, kind, storage_path, sha256, bytes, mime) values ($1,$2,'bill',$3,$4,10,'image/png')`,
    [bad, A.org, `${A.org}/${uuid()}/x.png`, 'a'.repeat(64)]), /storage path/);
  const ev = await evidenceRow(t, A.u.staff, A.org, { kind: 'bill' });
  await rejects(evidenceRow(t, A.u.staff, A.org, { sha: ev.hash }), /duplicate key|unique/);
  const mine = await evidenceRow(t, A.u.student, A.org);
  const studentSees = (await t.q(A.u.student2, 'select id from public.evidence')).map((r) => r.id);
  assert.ok(!studentSees.includes(mine.id) && !studentSees.includes(ev.id), 'students see only their own evidence');
  assert.equal((await t.q(A.u.student2, 'select name from storage.objects where name = $1', [mine.path])).length, 0);
  assert.equal((await t.q(A.u.student, 'select name from storage.objects where name = $1', [mine.path])).length, 1);

  await rejects(t.q(A.u.student, 'select public.confirm_evidence($1, $2)', [ev.id, { units_kwh: 1200 }]), /evidence.confirm/);
  await t.q(A.u.staff, 'select public.confirm_evidence($1, $2, $3)', [ev.id, { units_kwh: 1200, period: '2026-11' }, A.s.canteen]);
  await t.q(A.u.staff, `insert into public.readings(id, org_id, site_id, resource, period_start, period_end, value, evidence_id)
                        values ($1, $2, $3, 'electricity_kwh', '2026-11-01', '2026-11-30', 1200, $4)`, [uuid(), A.org, A.s.canteen, ev.id]);
  await rejects(t.q(A.u.staff, 'select public.verify_evidence($1, true)', [ev.id]), /evidence.verify/);
  await t.q(A.u.verifier, 'select public.verify_evidence($1, true, $2)', [ev.id, 'Matches the bill']);
  const [r] = await t.admin('select status, verified_by from public.readings where evidence_id = $1', [ev.id]);
  assert.equal(r.status, 'verified');
  assert.equal(r.verified_by, A.u.verifier.id);
});

test('missing readings are stored as missing, not zero', async () => {
  await rejects(t.q(A.u.staff, `insert into public.readings(id, org_id, site_id, resource, period_start, period_end, value, quality)
                                values ($1, $2, $3, 'water_kl', '2026-10-01', '2026-10-31', 0, 'unavailable')`, [uuid(), A.org, A.s.canteen]), /check constraint/);
  await t.q(A.u.staff, `insert into public.readings(id, org_id, site_id, resource, period_start, period_end, value, quality)
                        values ($1, $2, $3, 'water_kl', '2026-10-01', '2026-10-31', null, 'unavailable')`, [uuid(), A.org, A.s.canteen]);
});

test('evidence quota and upload rate limit are enforced server-side', async () => {
  await t.admin('update public.organizations set evidence_quota = (select count(*) from public.evidence where org_id = $1) where id = $1', [A.org]);
  await rejects(evidenceRow(t, A.u.staff, A.org), /quota/);
  await t.admin('update public.organizations set evidence_quota = 2000 where id = $1', [A.org]);
});

test('learning-space bookings: roles, overlaps and closures', async () => {
  const at = (h) => `2027-01-11T${String(h).padStart(2, '0')}:00:00Z`;
  const book = (user, site, s, e, kind = 'teaching') => t.q(user,
    `insert into public.space_bookings(org_id, site_id, starts_at, ends_at, purpose, kind) values ($1,$2,$3,$4,'Class',$5)`, [A.org, site, at(s), at(e), kind]);
  await rejects(book(A.u.student, A.s.lab, 9, 10), /row-level security/);
  await book(A.u.teacher, A.s.lab, 9, 11);
  await rejects(book(A.u.teacher, A.s.lab, 10, 12), /already booked/);
  await book(A.u.teacher, A.s.lab, 11, 12);
  await rejects(book(A.u.teacher, A.s.canteen, 9, 10), /not bookable/);
  await rejects(book(A.u.teacher, A.s.library, 13, 14, 'closure'), /facility management/);
  await book(A.u.manager, A.s.library, 13, 14, 'closure');
  await rejects(t.q(A.u.teacher, `insert into public.space_bookings(org_id, site_id, starts_at, ends_at, purpose) values ($1,$2,$3,$4,'x')`,
    [A.org, A.s.lab, at(15), at(14)]), /must end after it starts/);
});

test('student missions: teams, membership limits and teacher review', async () => {
  const [{ id: mission }] = await t.q(A.u.teacher, `insert into public.missions(org_id, title, theme, ends_on, max_team_size, points)
    values ($1, 'Switch-off audit', 'energy', current_date + 14, 1, 40) returning id`, [A.org]);
  await rejects(t.q(A.u.student, `insert into public.missions(org_id, title, theme, ends_on) values ($1, 'Mine', 'energy', current_date + 1)`, [A.org]), /row-level security/);
  const [{ id: team }] = await t.q(A.u.student, `insert into public.teams(org_id, mission_id, name) values ($1, $2, 'Watts Up') returning id`, [A.org, mission]);
  await t.q(A.u.student, 'select public.join_team($1)', [team]);
  await rejects(t.q(A.u.student, 'select public.join_team($1)', [team]), /full|already/);
  await rejects(t.q(A.u.student2, 'select public.join_team($1)', [team]), /full/);
  const [{ id: task }] = await t.q(A.u.student, `insert into public.tasks(org_id, team_id, title) values ($1, $2, 'Count lights left on') returning id`, [A.org, team]);
  await rejects(t.q(A.u.student2, 'select public.set_task_status($1, $2)', [task, 'done']), /team members/);
  await t.q(A.u.student, 'select public.set_task_status($1, $2)', [task, 'done']);
  const sub = uuid();
  await rejects(t.q(A.u.student2, `insert into public.submissions(id, org_id, team_id, summary) values ($1, $2, $3, 'Not my team at all')`, [uuid(), A.org, team]), /row-level security/);
  await t.q(A.u.student, `insert into public.submissions(id, org_id, team_id, summary, measured_value, measured_unit)
                          values ($1, $2, $3, 'Found 14 rooms with lights on after 6 pm', 14, 'rooms')`, [sub, A.org, team]);
  assert.equal((await t.q(A.u.student2, 'select * from public.submissions where id = $1', [sub])).length, 0);
  await rejects(t.q(A.u.student, 'select public.review_submission($1, true, $2, 10)', [sub, 'ok']), /mission.manage/);
  await rejects(t.q(A.u.teacher, 'select public.review_submission($1, true, $2, 99)', [sub, 'ok']), /points must be/);
  await t.q(A.u.teacher, 'select public.review_submission($1, true, $2, 35)', [sub, 'Clear method; repeat next week']);
  const [s] = await t.admin('select status, awarded_points from public.submissions where id = $1', [sub]);
  assert.deepEqual(s, { status: 'accepted', awarded_points: 35 });
});

// ---------------------------------------------------------------------------
// Planning: fictional MissionGuard-style example
// ---------------------------------------------------------------------------
async function planningSetup() {
  const [{ id: access }] = await t.q(A.u.manager, `insert into public.service_requirements(org_id, site_id, category, name, metric, baseline, floor)
    values ($1, $2, 'accessibility', 'Step-free route to Chemistry Lab 2', 'accessible routes', 0, 1) returning id`, [A.org, A.s.lab]);
  const cand = async (title, capital, benefit, extra = {}) => {
    const [{ id }] = await t.q(A.u.manager, `insert into public.candidates(org_id, title, capital, annual_benefit, annual_om, staff_hours, exclusive_group, service_effects, mandatory, status)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'ready') returning id`,
      [A.org, title, capital, benefit, extra.om ?? 0, extra.staff ?? 10, extra.group ?? '', extra.service ?? {}, extra.mandatory ?? false]);
    return id;
  };
  const ramp = await cand('Ramp and handrail', 300000, 0, { service: { [access]: 1 } });
  const ledA = await cand('LED retrofit, full', 250000, 90000, { group: 'led' });
  const ledB = await cand('LED retrofit, corridors only', 120000, 40000, { group: 'led' });
  const solar = await cand('Rooftop solar 10 kW', 450000, 110000, { om: 5000 });
  const [{ id: scenario }] = await t.q(A.u.manager, `insert into public.scenarios(org_id, name, budget, discount_rate, years)
    values ($1, 'FY27 capital round', 800000, 0.08, 10) returning id`, [A.org]);
  return { access, ramp, ledA, ledB, solar, scenario };
}

const npv = (capital, net, rate = 0.08, years = 10) => Math.round(((1 - (1 + rate) ** -years) / rate * net - capital) * 100) / 100;

test('plans are re-checked by the server and approval reserves budget atomically', async () => {
  const p = await planningSetup();
  await rejects(t.q(A.u.student, 'select public.planning_snapshot($1)', [p.scenario]), /plan.create/);
  const [{ planning_snapshot: snap }] = await t.q(A.u.manager, 'select public.planning_snapshot($1)', [p.scenario]);
  assert.equal(snap.inputs.options.length, 4);
  const submit = (sel, claimed, hash = snap.hash, user = A.u.manager) =>
    t.q(user, 'select public.submit_plan($1, $2, $3, $4, $5, $6) as id', [p.scenario, sel, hash, 'test', 'optimal', claimed]);

  await rejects(submit([p.ledA, p.solar], npv(700000, 195000)), /rejected by server check: .*falls below its floor/);
  await rejects(submit([p.ramp, p.ledA, p.ledB], 0), /rejected by server check: .*two alternatives/);
  await rejects(submit([p.ramp, p.ledA, p.solar], npv(1000000, 195000)), /rejected by server check: .*capital exceeds budget/);
  await rejects(submit([p.ramp, p.ledA], 12345), /does not match/);
  await rejects(submit([p.ramp, p.ledA], npv(550000, 90000), 'f'.repeat(64)), /changed after you solved/);
  await rejects(submit([p.ramp, uuid()], 0), /rejected by server check: .*not ready/);

  const claimed = npv(550000, 90000);
  const [{ id: plan }] = await submit([p.ramp, p.ledA], claimed);
  const [stored] = await t.admin('select npv::float as npv, capital::float as capital, checks from public.plans where id = $1', [plan]);
  assert.equal(stored.capital, 550000);
  assert.ok(Math.abs(stored.npv - claimed) < 0.01);
  assert.match(stored.checks.optimality, /not re-proved/);

  const [{ id: budget }] = await t.q(A.u.finance, `insert into public.budgets(org_id, name, fiscal_year, amount) values ($1, 'Capital FY27', '2026-27', 600000) returning id`, [A.org]);
  await rejects(t.q(A.u.manager, 'select public.decide_plan($1, true, $2, $3)', [plan, budget, 'Looks right']), /plan.approve/);
  await rejects(t.q(A.u.finance, 'select public.decide_plan($1, true, $2, $3)', [plan, budget, '']), /reason/);
  await t.q(A.u.finance, 'select public.decide_plan($1, true, $2, $3)', [plan, budget, 'Protects access to the lab']);
  await rejects(t.q(A.u.finance, 'select public.decide_plan($1, true, $2, $3)', [plan, budget, 'again']), /already approved/);
  const [res] = await t.admin('select amount::float as amount from public.budget_reservations where plan_id = $1', [plan]);
  assert.equal(res.amount, 550000);
  await rejects(t.q(A.u.finance, 'update public.budgets set amount = 100000 where id = $1', [budget]), /below the/);

  // A second plan that does not fit the remaining ₹50,000 is refused and reserves nothing.
  const [{ planning_snapshot: snap2 }] = await t.q(A.u.manager, 'select public.planning_snapshot($1)', [p.scenario]);
  const [{ id: plan2 }] = await submit([p.ramp, p.ledB], npv(420000, 40000), snap2.hash);
  await rejects(t.q(A.u.finance, 'select public.decide_plan($1, true, $2, $3)', [plan2, budget, 'Second round']), /available/);
  assert.equal((await t.admin('select count(*)::int as n from public.budget_reservations where budget_id = $1', [budget]))[0].n, 1);

  // Projects created at approval; completion and verification are segregated.
  const projects = await t.q(A.u.staff, 'select id, title from public.projects where plan_id = $1 order by title', [plan]);
  assert.deepEqual(projects.map((r) => r.title), ['LED retrofit, full', 'Ramp and handrail']);
  const k = projects[0].id;
  await t.q(A.u.manager, 'select public.update_project($1, $2, $3, $4, $5)', [k, 'in_progress', '2027-01-05', '2027-02-28', A.u.staff.id]);
  await t.q(A.u.staff, 'select public.complete_project($1, $2)', [k, 'All corridor and classroom fittings replaced']);
  await rejects(t.q(A.u.staff, 'select public.verify_project($1, true, $2)', [k, 'ok']), /project.verify/);
  await t.q(A.u.verifier, 'select public.verify_project($1, true, $2)', [k, 'Inspected 40 fittings']);
});

test('a plan approved against changed inputs is refused as stale', async () => {
  const [{ id: scenario }] = await t.q(A.u.manager, `insert into public.scenarios(org_id, name, budget) values ($1, 'Stale check', 5000000) returning id`, [A.org]);
  const [{ planning_snapshot: snap }] = await t.q(A.u.manager, 'select public.planning_snapshot($1)', [scenario]);
  const ready = snap.inputs.options.find((o) => o.title === 'Ramp and handrail');
  const [{ evaluate }] = await t.admin('select app.evaluate($1::jsonb, $2::uuid[]) as evaluate', [snap.inputs, [ready.id]]);
  const [{ id: plan }] = await t.q(A.u.manager, 'select public.submit_plan($1, $2, $3, $4, $5, $6) as id', [scenario, [ready.id], snap.hash, 'test', 'feasible', evaluate.npv]);
  await t.q(A.u.manager, `update public.candidates set annual_benefit = annual_benefit + 1 where title = 'Rooftop solar 10 kW' and org_id = $1`, [A.org]);
  const [{ id: budget }] = await t.q(A.u.finance, `insert into public.budgets(org_id, name, fiscal_year, amount) values ($1, 'Reserve', '2026-27', 9000000) returning id`, [A.org]);
  await rejects(t.q(A.u.finance, 'select public.decide_plan($1, true, $2, $3)', [plan, budget, 'Approve']), /stale/);
});
