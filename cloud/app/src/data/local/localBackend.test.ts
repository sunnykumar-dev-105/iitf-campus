// The demo backend mirrors the database rules; these tests hold it to the same
// segregation-of-duties and validation rules as supabase/tests/*.test.mjs.
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalBackend } from './localBackend';
import type { Role } from '../types';
import { solve } from '../../domain/planner';

let b: LocalBackend;
const as = async (role: Role, n = 0) => { const p = b.personas().filter((x) => x.roles.includes(role))[n]; await b.setPersona(p.id); return p.id; };
const reject = async (p: Promise<unknown>, re: RegExp) => { await expect(p).rejects.toThrow(re); };

beforeEach(async () => { b = await LocalBackend.open(); await b.reset(); });

describe('demo backend mirrors the database rules', () => {
  it('denies actions outside a role', async () => {
    await as('student');
    const [sc] = await b.select('scenarios');
    await reject(b.rpc('planning_snapshot', { p_scenario: sc.id }), /plan\.create required/);
    await reject(b.insert('readings', { id: crypto.randomUUID(), org_id: b.identity().orgId, site_id: (await b.select('sites'))[1].id, resource: 'water_kl', period_start: '2026-01-01', period_end: '2026-01-31', value: 3, quality: 'measured' }), /evidence\.confirm required/);
  });

  it('a repair is verified by someone other than its resolver', async () => {
    const staff = await as('facility_staff');
    const [site] = (await b.select('sites')).filter((s) => s.kind === 'toilet');
    await as('student');
    const id = crypto.randomUUID();
    await b.insert('issues', { id, org_id: b.identity().orgId, site_id: site.id, category: 'water', title: 'Tap running in ground-floor toilet' });
    await as('facility_manager');
    await b.rpc('assign_issue', { p_issue: id, p_assignee: staff });
    await as('facility_staff');
    await reject(b.rpc('resolve_issue', { p_issue: id, p_note: 'fixed' }), /at least 10/);
    await b.rpc('resolve_issue', { p_issue: id, p_note: 'Replaced the washer; no leak after 10 minutes.' });
    await as('verifier');
    await b.rpc('verify_issue', { p_issue: id, p_accept: true });
    expect((await b.select('issue_board')).find((i) => i.id === id)?.status).toBe('verified');
  });

  it('a resolver who is also a verifier cannot check their own work', async () => {
    const fm = await as('facility_manager');
    const [site] = (await b.select('sites')).filter((s) => s.kind === 'lab');
    const id = crypto.randomUUID();
    await b.insert('issues', { id, org_id: b.identity().orgId, site_id: site.id, category: 'electrical', title: 'Socket sparks at bench 4' });
    await b.rpc('assign_issue', { p_issue: id, p_assignee: fm });
    await b.rpc('resolve_issue', { p_issue: id, p_note: 'Socket replaced and tested with a meter.' });
    await reject(b.rpc('verify_issue', { p_issue: id, p_accept: true }), /cannot verify/);
  });

  it('plans: server check, stale inputs, author is not the approver, budget reservation', async () => {
    await as('facility_manager');
    const sc = (await b.select('scenarios')).find((s) => s.budget === 1000000)!;
    const snap = await b.rpc('planning_snapshot', { p_scenario: sc.id }) as { inputs: Parameters<typeof solve>[0]; hash: string };
    const r = solve(snap.inputs);
    expect(r.status).toBe('optimal');
    const npv = r.evaluation!.npv;
    await reject(b.rpc('submit_plan', { p_scenario: sc.id, p_selected: r.ids, p_inputs_hash: 'stale', p_solver: 't', p_solver_status: 'optimal', p_claimed_npv: npv }), /changed after you solved/);
    await reject(b.rpc('submit_plan', { p_scenario: sc.id, p_selected: r.ids, p_inputs_hash: snap.hash, p_solver: 't', p_solver_status: 'optimal', p_claimed_npv: npv + 1000 }), /does not match/);
    const ramp = snap.inputs.options.find((o) => /ramp/i.test(o.title))!;
    await reject(b.rpc('submit_plan', { p_scenario: sc.id, p_selected: r.ids.filter((x) => x !== ramp.id), p_inputs_hash: snap.hash, p_solver: 't', p_solver_status: 'feasible', p_claimed_npv: 0 }), /rejected by server check/);
    const plan = await b.rpc('submit_plan', { p_scenario: sc.id, p_selected: r.ids, p_inputs_hash: snap.hash, p_solver: 't', p_solver_status: 'optimal', p_claimed_npv: npv }) as string;
    const [budget] = await b.select('budgets');
    await as('admin');
    await b.rpc('decide_plan', { p_plan: plan, p_approve: true, p_budget: budget.id, p_note: 'Within the capital budget.' });
    const reserved = (await b.select('budget_reservations')).reduce((a, x) => a + x.amount, 0);
    expect(reserved).toBe(r.evaluation!.capital);
    expect((await b.select('projects')).length).toBe(r.ids.length);
  });

  it('an author cannot approve their own plan', async () => {
    await as('admin');
    const sc = (await b.select('scenarios')).find((s) => s.budget === 1000000)!;
    const snap = await b.rpc('planning_snapshot', { p_scenario: sc.id }) as { inputs: Parameters<typeof solve>[0]; hash: string };
    const r = solve(snap.inputs);
    const plan = await b.rpc('submit_plan', { p_scenario: sc.id, p_selected: r.ids, p_inputs_hash: snap.hash, p_solver: 't', p_solver_status: 'optimal', p_claimed_npv: r.evaluation!.npv }) as string;
    await reject(b.rpc('decide_plan', { p_plan: plan, p_approve: true, p_budget: (await b.select('budgets'))[0].id, p_note: 'looks good' }), /author of a plan cannot decide/);
  });

  it('the tight-year scenario is infeasible by ₹30,000', async () => {
    await as('facility_manager');
    const sc = (await b.select('scenarios')).find((s) => s.budget === 700000)!;
    const snap = await b.rpc('planning_snapshot', { p_scenario: sc.id }) as { inputs: Parameters<typeof solve>[0] };
    expect(solve(snap.inputs).status).toBe('infeasible');
    const { diagnose } = await import('../../domain/planner');
    expect(diagnose(snap.inputs).minimumBudget).toBe(730000);
  });

  it('evidence: duplicates refused; verification independent of uploader and confirmer', async () => {
    await as('facility_staff');
    const org = b.identity().orgId;
    const id = crypto.randomUUID();
    const row = { id, org_id: org, kind: 'bill' as const, storage_path: `${org}/${id}/bill.jpg`, sha256: 'a'.repeat(64), bytes: 1000, mime: 'image/jpeg' };
    await b.insert('evidence', row);
    const id2 = crypto.randomUUID();
    await reject(b.insert('evidence', { ...row, id: id2, storage_path: `${org}/${id2}/bill.jpg` }), /already been uploaded/);
    await b.rpc('confirm_evidence', { p_evidence: id, p_fields: { value: 10 } });
    await as('facility_manager');
    await reject(b.rpc('verify_evidence', { p_evidence: id, p_accept: true }), /evidence\.verify required/);
    await as('verifier');
    await b.rpc('verify_evidence', { p_evidence: id, p_accept: true });
    expect((await b.select('evidence')).find((e) => e.id === id)?.status).toBe('verified');
  });

  it('missing readings stay missing (no value), and duplicates per period are refused', async () => {
    await as('facility_staff');
    const org = b.identity().orgId;
    const site = (await b.select('sites')).find((s) => s.kind === 'building')!;
    const base = { org_id: org, site_id: site.id, resource: 'water_kl' as const, period_start: '2030-01-01', period_end: '2030-01-31' };
    await reject(b.insert('readings', { ...base, id: crypto.randomUUID(), value: 0, quality: 'unavailable' }), /missing reading has no value/);
    await b.insert('readings', { ...base, id: crypto.randomUUID(), value: null, quality: 'unavailable' });
    await reject(b.insert('readings', { ...base, id: crypto.randomUUID(), value: 5, quality: 'measured' }), /already a reading/);
  });

  it('bookings cannot overlap, and only facility management closes a space', async () => {
    await as('teacher');
    const org = b.identity().orgId;
    const room = (await b.select('sites')).find((s) => s.bookable)!;
    const day = '2031-03-03';
    await b.insert('space_bookings', { org_id: org, site_id: room.id, starts_at: `${day}T09:00:00Z`, ends_at: `${day}T10:00:00Z`, purpose: 'Lecture', kind: 'teaching' });
    await reject(b.insert('space_bookings', { org_id: org, site_id: room.id, starts_at: `${day}T09:30:00Z`, ends_at: `${day}T11:00:00Z`, purpose: 'Clash', kind: 'teaching' }), /already booked/);
    await reject(b.insert('space_bookings', { org_id: org, site_id: room.id, starts_at: `${day}T12:00:00Z`, ends_at: `${day}T13:00:00Z`, purpose: 'Repair', kind: 'closure' }), /only facility management/);
  });

  it('missions: one team per mission per student; teacher reviews within the points limit', async () => {
    await as('student', 0);
    const org = b.identity().orgId;
    const leak = (await b.select('missions')).find((m) => m.title === 'Leak hunt')!;
    const team = crypto.randomUUID();
    await b.insert('teams', { id: team, org_id: org, mission_id: leak.id, name: 'Drip Detectives' });
    await b.rpc('join_team', { p_team: team });
    await reject(b.rpc('join_team', { p_team: team }), /already in a team/);
    const sub = crypto.randomUUID();
    await b.insert('submissions', { id: sub, org_id: org, team_id: team, summary: 'Found 3 dripping taps in the hostel block.' });
    await as('teacher');
    await reject(b.rpc('review_submission', { p_submission: sub, p_accept: true, p_feedback: 'ok', p_points: leak.points + 1 }), /points must be between/);
    await b.rpc('review_submission', { p_submission: sub, p_accept: true, p_feedback: 'Good work', p_points: leak.points });
    expect((await b.select('submissions')).find((s) => s.id === sub)?.awarded_points).toBe(leak.points);
  });

  it('export and import round-trip; foreign files are refused', async () => {
    const text = b.exportJson();
    await b.reset();
    await b.importJson(text);
    expect((await b.select('sites')).length).toBeGreaterThan(10);
    await reject(b.importJson('{"format":"other"}'), /not an IITF Campus demo export/);
  });
});
