// Local demonstration backend: the fictional campus lives in this browser's
// IndexedDB. It applies the same rules as the database (insert guards, capability
// checks, segregation of duties, plan re-evaluation, budget reservation) so the
// demo behaves like the cloud edition. Nothing here is ever sent to a server.
import { get, set, del, keys } from 'idb-keyval';
import { Backend, BackendError } from '../backend';
import { can, type Evidence, type Identity, type Inserts, type Issue, type Role, type RpcName, type Rpcs, type TableName, type Tables } from '../types';
import { PERSONAS, ORG, seedState, type LocalState, type Persona } from './seed';
import { buildInputs, sha256Hex } from '../../domain/snapshot';
import { evaluate } from '../../domain/planner';

const STATE_KEY = 'iitf-demo-state-v1';
const PERSONA_KEY = 'iitf-demo-persona';
const FILE_PREFIX = 'iitf-demo-file:';

const fail = (msg: string, code = '22023'): never => { throw new BackendError(msg, code); };
const now = () => new Date().toISOString();

export class LocalBackend implements Backend {
  readonly mode = 'demo' as const;
  private s!: LocalState;
  private persona: Persona = PERSONAS[0];
  private listeners = new Set<() => void>();

  static async open(): Promise<LocalBackend> {
    const b = new LocalBackend();
    b.s = (await get<LocalState>(STATE_KEY)) ?? seedState();
    const pid = await get<string>(PERSONA_KEY);
    b.persona = PERSONAS.find((p) => p.id === pid) ?? PERSONAS[0];
    await b.save();
    return b;
  }

  personas() { return PERSONAS; }
  currentPersona() { return this.persona; }
  async setPersona(id: string) {
    this.persona = PERSONAS.find((p) => p.id === id) ?? PERSONAS[0];
    await set(PERSONA_KEY, this.persona.id);
    this.emit();
  }
  async reset() {
    for (const k of await keys()) if (String(k).startsWith(FILE_PREFIX)) await del(k);
    this.s = seedState();
    await this.save();
    this.emit();
  }
  /** Export the whole demo workspace (for backup or moving to another browser). */
  exportJson() { return JSON.stringify({ format: 'iitf-campus-demo', exportedAt: now(), state: this.s }, null, 1); }
  async importJson(text: string) {
    const data = JSON.parse(text);
    if (data?.format !== 'iitf-campus-demo' || !data.state?.organizations) fail('This file is not an IITF Campus demo export.');
    this.s = data.state;
    await this.save();
    this.emit();
  }
  seededAt() { return this.s.seededAt; }

  identity(): Identity {
    return { userId: this.persona.id, orgId: ORG, roles: this.persona.roles, displayName: this.persona.name, email: null };
  }
  private get uid() { return this.persona.id; }
  private get roles(): Role[] { return this.persona.roles; }
  private require(cap: string) { if (!can(this.roles, cap)) fail(`permission denied: ${cap} required`, '42501'); }
  private rolesOf(user: string): Role[] { return this.s.memberships.find((m) => m.user_id === user)?.roles ?? []; }
  private async save() { await set(STATE_KEY, this.s); }
  private emit() { this.listeners.forEach((f) => f()); }
  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private async commit() { await this.save(); this.emit(); }
  private audit(action: string, type: string, id: string, summary: string) {
    this.s.audit_log.unshift({ id: ++this.s.seq, org_id: ORG, actor: this.uid, action, object_type: type, object_id: id, summary, at: now() });
  }

  async select<T extends TableName>(table: T): Promise<Tables[T][]> {
    const s = this.s;
    switch (table) {
      case 'issue_board': {
        const manager = can(this.roles, 'issue.assign');
        return s.issues.map((i) => ({
          ...i,
          reporter: i.confidential && i.reporter !== this.uid && !manager ? null : i.reporter,
          overdue: ['reported', 'assigned', 'reopened'].includes(i.status) && !!i.due_at && i.due_at < now(),
        })) as Tables[T][];
      }
      case 'evidence':
        return s.evidence.filter((e) => e.submitted_by === this.uid || can(this.roles, 'evidence.confirm') || can(this.roles, 'evidence.verify') || can(this.roles, 'mission.manage')) as Tables[T][];
      case 'submissions': {
        const mine = new Set(s.team_members.filter((m) => m.user_id === this.uid).map((m) => m.team_id));
        return s.submissions.filter((x) => mine.has(x.team_id) || can(this.roles, 'mission.manage')) as Tables[T][];
      }
      case 'audit_log':
        return (can(this.roles, 'audit.read') ? s.audit_log : []) as Tables[T][];
      default:
        return structuredClone((s as unknown as Record<string, Tables[T][]>)[table] ?? []);
    }
  }

  async insert<T extends keyof Inserts>(table: T, row: Inserts[T]): Promise<void> {
    const s = this.s;
    const r = row as Record<string, any>;
    const site = (id: string | null | undefined) => (id ? s.sites.find((x) => x.id === id) : undefined);
    const exists = (arr: { id: string }[]) => !!r.id && arr.some((x) => x.id === r.id);
    switch (table) {
      case 'issues': {
        if (exists(s.issues)) return; // idempotent retry
        if (!site(r.site_id)) fail('place belongs to another organisation', '42501');
        if (r.photo_id && !s.evidence.some((e) => e.id === r.photo_id)) fail('photo has not synced yet', '23503');
        if ((r.title ?? '').trim().length < 3) fail('Give the problem a short title (at least 3 characters).');
        const recent = s.issues.filter((i) => i.reporter === this.uid && Date.now() - Date.parse(i.created_at) < 3600e3).length;
        if (recent >= 30) fail('report rate limit: 30 per hour', '54000');
        const priority = r.priority ?? 'normal';
        const hours = { urgent: 4, high: 24, normal: 72, low: 168 }[priority as Issue['priority']];
        const issue: Issue = {
          id: r.id, org_id: ORG, site_id: r.site_id, category: r.category, title: r.title.trim(), description: r.description ?? '', priority,
          status: 'reported', confidential: !!r.confidential, photo_id: r.photo_id ?? null, reporter: this.uid, assignee: null,
          due_at: new Date(Date.now() + hours * 3600e3).toISOString(), resolution_note: '', resolved_by: null, resolved_at: null,
          verified_by: null, verified_at: null, created_at: now(), overdue: false,
        };
        s.issues.unshift(issue);
        s.issue_events.push({ id: ++s.seq, org_id: ORG, issue_id: issue.id, actor: this.uid, kind: 'reported', note: '', at: now() });
        break;
      }
      case 'evidence': {
        this.require('evidence.upload');
        if (exists(s.evidence)) return;
        const parts = String(r.storage_path).split('/');
        if (parts.length !== 3 || parts[0] !== ORG || parts[1] !== r.id || !/^[A-Za-z0-9._-]{1,100}$/.test(parts[2])) fail('storage path must be <org>/<evidence id>/<file name>');
        if (s.evidence.some((e) => e.sha256 === r.sha256)) fail('This exact file has already been uploaded (duplicate).', '23505');
        if (s.evidence.length >= s.organizations[0].evidence_quota) fail('evidence quota for this workspace is used up', '54000');
        if (r.bytes > 5242880) fail('Files must be 5 MB or smaller.');
        s.evidence.unshift({ id: r.id, org_id: ORG, site_id: r.site_id ?? null, kind: r.kind, storage_path: r.storage_path, sha256: r.sha256, bytes: r.bytes, mime: r.mime,
          status: 'uploaded', ocr: r.ocr ?? {}, fields: {}, note: '', submitted_by: this.uid, confirmed_by: null, verified_by: null, created_at: now() });
        this.audit('insert', 'evidence', r.id, 'Evidence uploaded');
        break;
      }
      case 'readings': {
        this.require('evidence.confirm');
        if (exists(s.readings)) return;
        if (!site(r.site_id)) fail('site belongs to another organisation', '42501');
        if ((r.quality === 'unavailable') !== (r.value === null)) fail('A missing reading has no value; a measured or estimated reading needs one.');
        if (r.value !== null && r.value < 0) fail('Readings cannot be negative.');
        if (r.evidence_id && !s.evidence.some((e) => e.id === r.evidence_id)) fail('evidence belongs to another organisation or has not synced yet', '23503');
        if (s.readings.some((x) => x.site_id === r.site_id && x.resource === r.resource && x.period_start === r.period_start && x.status !== 'rejected')) fail('There is already a reading for this meter and period.', '23505');
        s.readings.push({ ...(r as Inserts['readings']), cost_inr: r.cost_inr ?? null, evidence_id: r.evidence_id ?? null, org_id: ORG, status: 'submitted', submitted_by: this.uid, verified_by: null, created_at: now() });
        break;
      }
      case 'space_bookings': {
        this.require('space.book');
        const sp = site(r.site_id);
        if (!sp) fail('space belongs to another organisation', '42501');
        if (!sp!.bookable) fail('this space is not bookable');
        if (['maintenance', 'closure'].includes(r.kind) && !can(this.roles, 'site.manage')) fail('only facility management can close a space', '42501');
        const a = Date.parse(r.starts_at), b = Date.parse(r.ends_at);
        if (!(b > a) || b - a > 12 * 3600e3) fail('a booking must end after it starts and last at most 12 hours');
        if (s.space_bookings.some((x) => x.site_id === r.site_id && Date.parse(x.starts_at) < b && Date.parse(x.ends_at) > a)) fail('the space is already booked for part of that time', '23P01');
        s.space_bookings.push({ id: r.id ?? crypto.randomUUID(), org_id: ORG, site_id: r.site_id, starts_at: r.starts_at, ends_at: r.ends_at, purpose: r.purpose, kind: r.kind, booked_by: this.uid });
        break;
      }
      case 'missions': {
        this.require('mission.manage');
        if ((r.title ?? '').trim().length < 3) fail('Give the mission a title.');
        s.missions.unshift({ id: crypto.randomUUID(), org_id: ORG, title: r.title.trim(), brief: r.brief ?? '', theme: r.theme, site_id: r.site_id ?? null, points: r.points,
          starts_on: now().slice(0, 10), ends_on: r.ends_on, max_team_size: r.max_team_size, created_by: this.uid });
        break;
      }
      case 'teams': {
        if (!(can(this.roles, 'mission.manage') || can(this.roles, 'mission.join'))) fail('new row violates row-level security policy', '42501');
        if (s.teams.some((t) => t.mission_id === r.mission_id && t.name === r.name)) fail('A team with that name already exists for this mission.', '23505');
        if ((r.name ?? '').trim().length < 2) fail('Give the team a name.');
        s.teams.push({ id: r.id ?? crypto.randomUUID(), org_id: ORG, mission_id: r.mission_id, name: r.name, created_by: this.uid });
        break;
      }
      case 'tasks': {
        const member = s.team_members.some((m) => m.team_id === r.team_id && m.user_id === this.uid);
        if (!member && !can(this.roles, 'mission.manage')) fail('Only team members can add tasks.', '42501');
        s.tasks.push({ id: crypto.randomUUID(), org_id: ORG, team_id: r.team_id, title: r.title, status: 'todo', assignee: null, due_on: r.due_on ?? null });
        break;
      }
      case 'submissions': {
        if (exists(s.submissions)) return;
        if (!s.team_members.some((m) => m.team_id === r.team_id && m.user_id === this.uid)) fail('Only team members can submit work.', '42501');
        if ((r.summary ?? '').trim().length < 10) fail('Describe what you found (at least 10 characters).');
        if (r.evidence_id && !s.evidence.some((e) => e.id === r.evidence_id)) fail('photo has not synced yet', '23503');
        s.submissions.unshift({ id: r.id, org_id: ORG, team_id: r.team_id, summary: r.summary, evidence_id: r.evidence_id ?? null, measured_value: r.measured_value ?? null,
          measured_unit: r.measured_unit ?? '', status: 'submitted', submitted_by: this.uid, reviewed_by: null, feedback: '', awarded_points: null, created_at: now() });
        break;
      }
      case 'candidates': {
        this.require('plan.create');
        if (r.capital < 0 || r.annual_benefit < 0 || r.annual_om < 0) fail('Amounts cannot be negative.');
        if (r.downside_factor < 0 || r.downside_factor > 1) fail('The downside factor must be between 0 and 1.');
        s.candidates.push({ ...(r as any), id: r.id ?? crypto.randomUUID(), org_id: ORG, created_by: this.uid });
        break;
      }
      case 'scenarios': {
        this.require('plan.create');
        s.scenarios.push({ ...(r as any), id: r.id ?? crypto.randomUUID(), org_id: ORG, created_by: this.uid });
        break;
      }
      case 'budgets': {
        this.require('budget.manage');
        s.budgets.push({ ...(r as any), id: r.id ?? crypto.randomUUID(), org_id: ORG });
        break;
      }
    }
    await this.commit();
  }

  async update(table: 'candidates' | 'scenarios' | 'budgets' | 'service_requirements', id: string, patch: Record<string, unknown>) {
    const cap = table === 'budgets' ? 'budget.manage' : table === 'service_requirements' ? 'service.manage' : 'plan.create';
    this.require(cap);
    const arr = this.s[table] as unknown as { id: string }[];
    const row = arr.find((x) => x.id === id);
    if (!row) fail('not found', 'P0002');
    if (table === 'budgets') {
      const reserved = this.s.budget_reservations.filter((x) => x.budget_id === id).reduce((a, x) => a + x.amount, 0);
      if (Number(patch.amount) < reserved) fail(`budget cannot be reduced below the ${reserved} already reserved`);
    }
    Object.assign(row!, patch);
    await this.commit();
  }

  async remove(_table: 'space_bookings', id: string) {
    const b = this.s.space_bookings.find((x) => x.id === id);
    if (!b) return;
    if (b.booked_by !== this.uid && !can(this.roles, 'site.manage')) fail('You can only cancel your own bookings.', '42501');
    this.s.space_bookings = this.s.space_bookings.filter((x) => x.id !== id);
    await this.commit();
  }

  async storeFile(path: string, file: Blob) { await set(FILE_PREFIX + path, file); }
  async fileUrl(ev: Evidence) {
    const blob = await get<Blob>(FILE_PREFIX + ev.storage_path);
    return blob ? URL.createObjectURL(blob) : null;
  }

  async rpc<N extends RpcName>(name: N, args: Rpcs[N]): Promise<unknown> {
    const s = this.s;
    const a = args as Record<string, any>;
    const issue = () => s.issues.find((i) => i.id === a.p_issue) ?? fail('issue not found', 'P0002');
    const event = (issue_id: string, kind: string, note = '') => s.issue_events.push({ id: ++s.seq, org_id: ORG, issue_id, actor: this.uid, kind, note, at: now() });
    let result: unknown = null;
    switch (name) {
      case 'assign_issue': {
        const i = issue();
        this.require('issue.assign');
        if (!can(this.rolesOf(a.p_assignee), 'issue.resolve')) fail('assignee cannot resolve issues');
        if (!['reported', 'assigned', 'reopened'].includes(i.status)) fail(`issue is ${i.status}`);
        Object.assign(i, { assignee: a.p_assignee, status: 'assigned' });
        event(i.id, 'assigned', a.p_note ?? '');
        break;
      }
      case 'resolve_issue': {
        const i = issue();
        this.require('issue.resolve');
        if (!['assigned', 'reopened'].includes(i.status)) fail('only assigned issues can be resolved');
        if (i.assignee !== this.uid && !can(this.roles, 'issue.assign')) fail('only the assignee can resolve this issue', '42501');
        if ((a.p_note ?? '').trim().length < 10) fail('describe what was done (at least 10 characters)');
        Object.assign(i, { status: 'resolved', resolved_by: this.uid, resolved_at: now(), resolution_note: a.p_note });
        event(i.id, 'resolved', a.p_note);
        break;
      }
      case 'verify_issue': {
        const i = issue();
        this.require('issue.verify');
        if (i.status !== 'resolved') fail('only resolved issues can be verified');
        if (i.resolved_by === this.uid) fail('the person who resolved an issue cannot verify it', '42501');
        if (a.p_accept) Object.assign(i, { status: 'verified', verified_by: this.uid, verified_at: now() });
        else Object.assign(i, { status: 'reopened', resolved_by: null, resolved_at: null });
        event(i.id, a.p_accept ? 'verified' : 'reopened', a.p_note ?? '');
        break;
      }
      case 'confirm_evidence': {
        const e = s.evidence.find((x) => x.id === a.p_evidence) ?? fail('evidence not found', 'P0002');
        this.require('evidence.confirm');
        if (!['uploaded', 'confirmed'].includes(e.status)) fail(`evidence is ${e.status}`);
        Object.assign(e, { fields: a.p_fields, status: 'confirmed', confirmed_by: this.uid, site_id: a.p_site ?? e.site_id });
        this.audit('evidence.confirm', 'evidence', e.id, 'Fields confirmed by a person');
        break;
      }
      case 'verify_evidence': {
        const e = s.evidence.find((x) => x.id === a.p_evidence) ?? fail('evidence not found', 'P0002');
        this.require('evidence.verify');
        if (e.status !== 'confirmed') fail('only confirmed evidence can be verified');
        if ([e.submitted_by, e.confirmed_by].includes(this.uid)) fail('verification must be independent of the submitter and the confirmer', '42501');
        Object.assign(e, { status: a.p_accept ? 'verified' : 'rejected', verified_by: this.uid, note: a.p_note ?? '' });
        for (const r of s.readings) if (r.evidence_id === e.id && r.status === 'submitted') Object.assign(r, { status: a.p_accept ? 'verified' : 'rejected', verified_by: this.uid });
        this.audit(a.p_accept ? 'evidence.verify' : 'evidence.reject', 'evidence', e.id, a.p_note ?? '');
        break;
      }
      case 'join_team': {
        const t = s.teams.find((x) => x.id === a.p_team) ?? fail('team not found', 'P0002');
        this.require('mission.join');
        const m = s.missions.find((x) => x.id === t.mission_id)!;
        if (m.ends_on < now().slice(0, 10)) fail('this mission has ended');
        if (s.team_members.filter((x) => x.team_id === t.id).length >= m.max_team_size) fail('team is full');
        const teamsOfMission = new Set(s.teams.filter((x) => x.mission_id === m.id).map((x) => x.id));
        if (s.team_members.some((x) => teamsOfMission.has(x.team_id) && x.user_id === this.uid)) fail('you are already in a team for this mission', '23505');
        s.team_members.push({ team_id: t.id, org_id: ORG, user_id: this.uid });
        break;
      }
      case 'set_task_status': {
        const k = s.tasks.find((x) => x.id === a.p_task) ?? fail('task not found', 'P0002');
        if (!s.team_members.some((m) => m.team_id === k.team_id && m.user_id === this.uid) && !can(this.roles, 'mission.manage')) fail('only team members can update this task', '42501');
        k.status = a.p_status;
        break;
      }
      case 'review_submission': {
        const sub = s.submissions.find((x) => x.id === a.p_submission) ?? fail('submission not found', 'P0002');
        this.require('mission.manage');
        if (sub.submitted_by === this.uid) fail('you cannot review your own submission', '42501');
        if (sub.status !== 'submitted') fail('already reviewed');
        const max = s.missions.find((m) => m.id === s.teams.find((t) => t.id === sub.team_id)?.mission_id)?.points ?? 0;
        if (a.p_accept && (a.p_points == null || a.p_points < 0 || a.p_points > max)) fail(`points must be between 0 and ${max}`);
        Object.assign(sub, { status: a.p_accept ? 'accepted' : 'returned', reviewed_by: this.uid, feedback: a.p_feedback ?? '', awarded_points: a.p_accept ? a.p_points : null });
        break;
      }
      case 'planning_snapshot': {
        this.require('plan.create');
        result = await this.snapshot(a.p_scenario);
        break;
      }
      case 'submit_plan': {
        this.require('plan.create');
        const snap = await this.snapshot(a.p_scenario);
        if (snap.hash !== a.p_inputs_hash) fail('the measures or scenario changed after you solved; solve again', '40001');
        const ev = evaluate(snap.inputs, a.p_selected);
        if (!ev.feasible) fail(`plan rejected by server check: ${ev.failures.join('; ')}`, '23514');
        if (Math.abs(ev.npv - a.p_claimed_npv) > 1) fail(`claimed NPV ${a.p_claimed_npv} does not match the check's ${ev.npv}`, '23514');
        const id = crypto.randomUUID();
        s.plans.unshift({ id, org_id: ORG, scenario_id: a.p_scenario, inputs_hash: snap.hash, selected: a.p_selected, solver: a.p_solver, solver_status: a.p_solver_status,
          capital: ev.capital, staff_hours: ev.staff, npv: ev.npv, npv_downside: ev.npv_downside,
          checks: { ...ev, optimality: a.p_solver_status === 'optimal' ? 'claimed optimal by the browser solver; not re-proved by the check' : 'feasible; optimality not claimed', inputs: snap.inputs },
          status: 'submitted', submitted_by: this.uid, decided_by: null, decision_note: '', budget_id: null, created_at: now() });
        this.audit('plan.submit', 'plan', id, 'Plan submitted for approval');
        result = id;
        break;
      }
      case 'decide_plan': {
        const p = s.plans.find((x) => x.id === a.p_plan) ?? fail('plan not found', 'P0002');
        this.require('plan.approve');
        if (p.status !== 'submitted') fail(`plan is already ${p.status}`);
        if (p.submitted_by === this.uid) fail('the author of a plan cannot decide on it', '42501');
        if ((a.p_note ?? '').trim().length < 5) fail('record the reason for the decision');
        if (!a.p_approve) {
          Object.assign(p, { status: 'rejected', decided_by: this.uid, decision_note: a.p_note });
          this.audit('plan.reject', 'plan', p.id, a.p_note);
          break;
        }
        const snap = await this.snapshot(p.scenario_id);
        if (snap.hash !== p.inputs_hash) fail('inputs changed since submission; the plan is stale', '40001');
        const b = s.budgets.find((x) => x.id === a.p_budget) ?? fail('budget not found in this workspace', 'P0002');
        const reserved = s.budget_reservations.filter((x) => x.budget_id === b.id).reduce((t, x) => t + x.amount, 0);
        if (b.amount - reserved < p.capital) fail(`budget has ${b.amount - reserved} available; the plan needs ${p.capital}`, '23514');
        s.budget_reservations.push({ id: crypto.randomUUID(), org_id: ORG, budget_id: b.id, plan_id: p.id, amount: p.capital });
        Object.assign(p, { status: 'approved', decided_by: this.uid, decision_note: a.p_note, budget_id: b.id });
        for (const cid of p.selected) {
          const c = s.candidates.find((x) => x.id === cid)!;
          s.projects.push({ id: crypto.randomUUID(), org_id: ORG, plan_id: p.id, candidate_id: c.id, site_id: c.site_id, title: c.title, category: c.category,
            budget_amount: c.capital, projected: { annual_benefit: c.annual_benefit, kwh: c.kwh_year, water: c.water_kl_year, basis: 'projection at approval' },
            status: 'planned', owner: null, start_on: null, due_on: null, completion_note: '', completed_by: null, verified_by: null, verification_note: '' });
        }
        this.audit('plan.approve', 'plan', p.id, a.p_note);
        break;
      }
      case 'update_project': {
        const k = s.projects.find((x) => x.id === a.p_project) ?? fail('project not found', 'P0002');
        this.require('project.manage');
        if (['completed', 'verified'].includes(k.status)) fail(`project is ${k.status}`);
        if (a.p_start && a.p_due && a.p_due < a.p_start) fail('The due date must be after the start date.');
        Object.assign(k, { status: a.p_status, start_on: a.p_start, due_on: a.p_due, owner: a.p_owner ?? k.owner });
        break;
      }
      case 'complete_project': {
        const k = s.projects.find((x) => x.id === a.p_project) ?? fail('project not found', 'P0002');
        if (!(can(this.roles, 'project.complete') || can(this.roles, 'project.manage') || k.owner === this.uid)) fail('permission denied: project.complete required', '42501');
        if (!['in_progress', 'returned'].includes(k.status)) fail('only projects in progress can be completed');
        if ((a.p_note ?? '').trim().length < 10) fail('describe the completed work');
        Object.assign(k, { status: 'completed', completed_by: this.uid, completion_note: a.p_note });
        this.audit('project.complete', 'project', k.id, a.p_note);
        break;
      }
      case 'verify_project': {
        const k = s.projects.find((x) => x.id === a.p_project) ?? fail('project not found', 'P0002');
        this.require('project.verify');
        if (k.status !== 'completed') fail('only completed projects can be verified');
        if ([k.completed_by, k.owner].includes(this.uid)) fail('verification must be independent of the owner and completer', '42501');
        Object.assign(k, { status: a.p_accept ? 'verified' : 'returned', verified_by: this.uid, verification_note: a.p_note ?? '' });
        this.audit(a.p_accept ? 'project.verify' : 'project.return', 'project', k.id, a.p_note ?? '');
        break;
      }
      default:
        fail(`${name} is available only in a cloud workspace`, '0A000');
    }
    await this.commit();
    return result;
  }

  private async snapshot(scenarioId: string) {
    const sc = this.s.scenarios.find((x) => x.id === scenarioId) ?? fail('scenario not found', 'P0002');
    const inputs = buildInputs(sc, this.s.candidates, this.s.service_requirements);
    return { inputs, hash: await sha256Hex(JSON.stringify(inputs)) };
  }
}
