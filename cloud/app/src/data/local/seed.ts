// Fictional demonstration campus. Every person, place, reading and amount here is
// invented for the demo and stored only in the visitor's browser.
import type {
  Booking, Budget, Candidate, Evidence, Issue, IssueEvent, Membership, Mission, Organization, Reading, Role, Scenario,
  ServiceRequirement, Site, SiteKind, Submission, Task, Team, TeamMember, Plan, Project, Reservation, AuditRow,
} from '../types';

export interface Persona { id: string; name: string; roles: Role[]; blurb: string }
export interface LocalState {
  version: number;
  seededAt: string;
  organizations: Organization[];
  memberships: Membership[];
  sites: Site[];
  space_bookings: Booking[];
  service_requirements: ServiceRequirement[];
  issues: Issue[];
  issue_events: IssueEvent[];
  evidence: Evidence[];
  readings: Reading[];
  missions: Mission[];
  teams: Team[];
  team_members: TeamMember[];
  tasks: Task[];
  submissions: Submission[];
  candidates: Candidate[];
  scenarios: Scenario[];
  budgets: Budget[];
  budget_reservations: Reservation[];
  plans: Plan[];
  projects: Project[];
  audit_log: AuditRow[];
  seq: number;
}

export const ORG = '00000000-0000-4000-8000-00000000c0de';
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export const PERSONAS: Persona[] = [
  { id: uid(1), name: 'Asha Menon', roles: ['admin'], blurb: 'Runs the workspace, approves people and campus changes.' },
  { id: uid(2), name: 'Ravi Kulkarni', roles: ['facility_manager'], blurb: 'Plans maintenance and improvements; assigns work orders.' },
  { id: uid(3), name: 'Imran Shaikh', roles: ['facility_staff'], blurb: 'Fixes problems, reads meters, captures bills in the field.' },
  { id: uid(4), name: 'Dr. Leela Das', roles: ['teacher'], blurb: 'Books labs and classrooms, runs student missions.' },
  { id: uid(5), name: 'Priya Singh', roles: ['student'], blurb: 'Reports problems, joins missions, builds a portfolio.' },
  { id: uid(6), name: 'Arjun Rao', roles: ['student'], blurb: 'Second-year student in the Watts Up team.' },
  { id: uid(7), name: 'Neha Joshi', roles: ['finance'], blurb: 'Holds the capital budget and approves funded plans.' },
  { id: uid(8), name: 'Kabir Sen', roles: ['verifier'], blurb: 'Independently verifies evidence, repairs and projects.' },
];

const S = (n: number) => uid(0x1000 + n);
type SiteSpec = [number, number | null, SiteKind, string, string, { x: number; y: number; w: number; h: number } | null, Partial<Site>?];
const SITES: SiteSpec[] = [
  [0, null, 'campus', 'Riverbend Institute campus', 'RIC', null],
  [1, 0, 'building', 'Academic Block A', 'ACA', { x: 60, y: 70, w: 270, h: 160 }, { capacity: 640, area_m2: 3200, accessible: true }],
  [2, 1, 'classroom', 'Room A-101', 'A101', null, { capacity: 70, bookable: true, accessible: true }],
  [3, 1, 'classroom', 'Room A-102', 'A102', null, { capacity: 70, bookable: true, accessible: true }],
  [4, 1, 'classroom', 'Room A-201 (first floor)', 'A201', null, { capacity: 60, bookable: true, accessible: false }],
  [5, 1, 'lab', 'Computer Lab A-204', 'A204', null, { capacity: 40, bookable: true, accessible: false }],
  [6, 0, 'building', 'Science Block', 'SCI', { x: 380, y: 50, w: 260, h: 180 }, { capacity: 300, area_m2: 2600, accessible: false }],
  [7, 6, 'lab', 'Chemistry Lab 2', 'CHEM2', null, { capacity: 36, bookable: true, accessible: false, essential: true }],
  [8, 6, 'lab', 'Physics Lab', 'PHY1', null, { capacity: 36, bookable: true, accessible: true, essential: true }],
  [9, 6, 'lab', 'Biology Lab', 'BIO1', null, { capacity: 30, bookable: true, accessible: true }],
  [10, 0, 'library', 'Central Library', 'LIB', { x: 690, y: 80, w: 230, h: 150 }, { capacity: 220, area_m2: 1400, accessible: true, bookable: true, essential: true }],
  [11, 0, 'hostel', 'Hostel North', 'HSN', { x: 60, y: 330, w: 240, h: 170 }, { capacity: 260, area_m2: 4100, accessible: false }],
  [12, 0, 'canteen', 'Canteen', 'CAN', { x: 360, y: 330, w: 170, h: 120 }, { capacity: 180, area_m2: 600, accessible: true }],
  [13, 0, 'office', 'Administration Block', 'ADM', { x: 590, y: 320, w: 170, h: 120 }, { capacity: 80, area_m2: 900, accessible: true }],
  [14, 0, 'plant', 'Pump house and water tanks', 'PMP', { x: 810, y: 330, w: 110, h: 90 }, { essential: true }],
  [15, 0, 'outdoor', 'Sports ground', 'GRD', { x: 360, y: 500, w: 320, h: 160 }],
  [16, 0, 'toilet', 'Accessible toilet, Academic Block', 'WC1', { x: 300, y: 250, w: 50, h: 40 }, { accessible: true }],
];

function iso(d: Date) { return d.toISOString(); }
function day(d: Date) { return d.toISOString().slice(0, 10); }
function mulberry(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function seedState(now = new Date()): LocalState {
  const rnd = mulberry(1372);
  const org: Organization = { id: ORG, name: 'Riverbend Institute (fictional demo campus)', kind: 'college', state: 'Fictional', is_demo: true, evidence_quota: 400 };
  const memberships: Membership[] = PERSONAS.map((p) => ({ org_id: ORG, user_id: p.id, roles: p.roles, display_name: p.name, active: true }));
  const pathOf = new Map<number, string>();
  const sites: Site[] = SITES.map(([n, parent, kind, name, code, geom, extra]) => {
    const path = (parent === null ? '' : pathOf.get(parent)!) + code + '/';
    pathOf.set(n, path);
    return {
      id: S(n), org_id: ORG, parent_id: parent === null ? null : S(parent), kind, name, code, path, geom: geom ?? {}, capacity: null, area_m2: null,
      accessible: null, bookable: false, essential: false, attrs: {}, active: true, ...extra,
    };
  });

  // Bookings for the current week (Monday–Saturday), teaching hours 09–17.
  const monday = new Date(now); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const bookings: Booking[] = [];
  const bookable = sites.filter((s) => s.bookable);
  let b = 0;
  for (let d = 0; d < 6; d++) {
    for (const s of bookable) {
      for (let h = 9; h < 17; h++) {
        const busy = rnd() < (s.kind === 'lab' ? 0.45 : s.kind === 'library' ? 0.1 : 0.55);
        if (!busy || (h === 13)) continue;
        const len = rnd() < 0.3 && h < 16 ? 2 : 1;
        const start = new Date(monday); start.setDate(monday.getDate() + d); start.setHours(h, 0, 0, 0);
        const end = new Date(start); end.setHours(h + len);
        if (bookings.some((x) => x.site_id === s.id && new Date(x.ends_at) > start && new Date(x.starts_at) < end)) continue;
        bookings.push({ id: uid(0x2000 + b++), org_id: ORG, site_id: s.id, starts_at: iso(start), ends_at: iso(end),
          purpose: s.kind === 'lab' ? ['Practical: titration', 'Practical: optics', 'Lab session B.Sc. II', 'Project work'][b % 4] : s.kind === 'library' ? 'Reading-room session' : ['Lecture: thermodynamics', 'Tutorial', 'Lecture: economics', 'Seminar'][b % 4],
          kind: s.kind === 'lab' ? 'lab' : 'teaching', booked_by: PERSONAS[3].id });
      }
    }
  }

  const services: ServiceRequirement[] = [
    { id: uid(0x3001), org_id: ORG, site_id: S(7), category: 'accessibility', name: 'Step-free route to Chemistry Lab 2', metric: 'accessible routes', unit: 'routes', baseline: 0, floor: 1, current_value: 0, protected: true, source: 'Institutional accessibility policy (fictional)', checked_at: day(now) },
    { id: uid(0x3002), org_id: ORG, site_id: S(10), category: 'library', name: 'Library opening hours', metric: 'hours per week', unit: 'h/week', baseline: 72, floor: 72, current_value: 72, protected: true, source: 'Academic council resolution (fictional)', checked_at: day(now) },
    { id: uid(0x3003), org_id: ORG, site_id: S(6), category: 'laboratory', name: 'Laboratory sessions available', metric: 'sessions per week', unit: 'sessions', baseline: 30, floor: 32, current_value: 30, protected: true, source: 'Timetable requirement (fictional)', checked_at: day(now) },
    { id: uid(0x3004), org_id: ORG, site_id: S(14), category: 'water', name: 'Working drinking-water points', metric: 'working points', unit: 'points', baseline: 6, floor: 6, current_value: 6, protected: true, source: 'Health and safety rule (fictional)', checked_at: day(now) },
    { id: uid(0x3005), org_id: ORG, site_id: S(16), category: 'sanitation', name: 'Accessible toilets on campus', metric: 'accessible toilets', unit: 'toilets', baseline: 1, floor: 2, current_value: 1, protected: true, source: 'Accessibility audit (fictional)', checked_at: day(now) },
  ];

  const cand = (n: number, title: string, category: string, capital: number, benefit: number, extra: Partial<Candidate> = {}): Candidate => ({
    id: uid(0x4000 + n), org_id: ORG, site_id: null, title, category, exclusive_group: '', capital, annual_benefit: benefit, annual_om: 0,
    downside_factor: 0.75, staff_hours: 20, kwh_year: 0, water_kl_year: 0, service_effects: {}, depends_on: [], mandatory: false,
    evidence_status: 'estimated', status: 'ready', created_by: PERSONAS[1].id, ...extra,
  });
  const candidates: Candidate[] = [
    cand(1, 'Ramp and handrail to Chemistry Lab 2', 'accessibility', 300000, 0, { site_id: S(7), service_effects: { [uid(0x3001)]: 1 }, staff_hours: 40, evidence_status: 'quoted' }),
    cand(2, 'Repair fume hood and gas lines, Chemistry Lab 2', 'teaching', 180000, 0, { site_id: S(7), service_effects: { [uid(0x3003)]: 4 }, staff_hours: 30, evidence_status: 'quoted' }),
    cand(3, 'Replace two failed water coolers', 'water', 90000, 4000, { site_id: S(14), service_effects: { [uid(0x3004)]: 2 }, staff_hours: 8, water_kl_year: 0 }),
    cand(4, 'LED retrofit, whole Academic Block', 'energy', 250000, 88000, { site_id: S(1), exclusive_group: 'led-aca', kwh_year: 8800, evidence_status: 'measured' }),
    cand(5, 'LED retrofit, corridors only', 'energy', 120000, 38000, { site_id: S(1), exclusive_group: 'led-aca', kwh_year: 3800 }),
    cand(6, 'Rooftop solar 10 kW, Administration Block', 'energy', 450000, 98000, { site_id: S(13), annual_om: 5000, kwh_year: 13500, staff_hours: 25, downside_factor: 0.7 }),
    cand(7, 'Accessible toilet retrofit, Science Block', 'accessibility', 250000, 0, { site_id: S(6), service_effects: { [uid(0x3005)]: 1 }, staff_hours: 35, evidence_status: 'quoted' }),
    cand(8, 'Occupancy timers for canteen lighting', 'energy', 35000, 21000, { site_id: S(12), kwh_year: 2100, downside_factor: 0.5 }),
    cand(9, 'BLDC ceiling fans, Hostel North (120 fans)', 'energy', 420000, 76000, { site_id: S(11), kwh_year: 7600, staff_hours: 60, downside_factor: 0.8 }),
    cand(10, 'Rainwater harvesting, Science Block roof', 'water', 160000, 18000, { site_id: S(6), water_kl_year: 900, staff_hours: 30 }),
    cand(11, 'Close Chemistry Lab 2 for six weeks to rebuild benches', 'teaching', 80000, 6000, { site_id: S(7), service_effects: { [uid(0x3003)]: -6 }, staff_hours: 20 }),
  ];
  const scenarios: Scenario[] = [
    { id: uid(0x5001), org_id: ORG, name: 'FY 2026–27 capital round', budget: 1000000, staff_hours: 220, max_projects: null, discount_rate: 0.08, years: 10, benefit_factor: 1, include_service_rules: true, created_by: PERSONAS[1].id },
    { id: uid(0x5002), org_id: ORG, name: 'Tight year: ₹7 lakh', budget: 700000, staff_hours: 220, max_projects: null, discount_rate: 0.08, years: 10, benefit_factor: 1, include_service_rules: true, created_by: PERSONAS[1].id },
  ];
  const budgets: Budget[] = [{ id: uid(0x6001), org_id: ORG, name: 'Capital works 2026–27', fiscal_year: '2026-27', amount: 1000000 }];

  // Monthly readings for the last 12 complete months.
  const readings: Reading[] = [];
  let rn = 0;
  const meters: [number, 'electricity_kwh' | 'water_kl', number][] = [[1, 'electricity_kwh', 9200], [6, 'electricity_kwh', 7400], [10, 'electricity_kwh', 3900], [11, 'electricity_kwh', 11800], [12, 'electricity_kwh', 2600], [13, 'electricity_kwh', 2100], [11, 'water_kl', 610], [0, 'water_kl', 980]];
  for (let m = 12; m >= 1; m--) {
    const start = new Date(now.getFullYear(), now.getMonth() - m, 1);
    const end = new Date(now.getFullYear(), now.getMonth() - m + 1, 0);
    const season = 1 + 0.25 * Math.sin(((start.getMonth() - 2) / 12) * 2 * Math.PI);
    for (const [site, resource, base] of meters) {
      const missing = site === 13 && m === 4;
      const value = missing ? null : Math.round(base * (resource === 'electricity_kwh' ? season : 1) * (0.92 + rnd() * 0.16));
      readings.push({ id: uid(0x7000 + rn++), org_id: ORG, site_id: S(site), resource, period_start: day(start), period_end: day(end), value,
        quality: missing ? 'unavailable' : 'measured', cost_inr: value === null ? null : Math.round(value * (resource === 'electricity_kwh' ? 9.4 : 32)),
        evidence_id: null, status: m > 2 ? 'verified' : 'submitted', submitted_by: PERSONAS[2].id, verified_by: m > 2 ? PERSONAS[7].id : null, created_at: iso(end) });
    }
  }

  const ago = (h: number) => iso(new Date(now.getTime() - h * 3600e3));
  const issue = (n: number, site: number, category: Issue['category'], title: string, status: Issue['status'], extra: Partial<Issue> = {}): Issue => ({
    id: uid(0x8000 + n), org_id: ORG, site_id: S(site), category, title, description: '', priority: 'normal', status, confidential: false, photo_id: null,
    reporter: PERSONAS[4].id, assignee: status === 'reported' ? null : PERSONAS[2].id, due_at: ago(-48), resolution_note: '', resolved_by: null, resolved_at: null,
    verified_by: null, verified_at: null, created_at: ago(30), overdue: false, ...extra,
  });
  const issues: Issue[] = [
    issue(1, 7, 'accessibility', 'Wheelchair user cannot reach Chemistry Lab 2 (steps only)', 'reported', { priority: 'high', description: 'Three steps at the lab entrance; no ramp. A student had to miss the practical.', due_at: ago(-12) }),
    issue(2, 12, 'water', 'Tap leaking continuously near canteen wash area', 'assigned', { reporter: PERSONAS[5].id, created_at: ago(80), due_at: ago(8), overdue: true }),
    issue(3, 11, 'electrical', 'Corridor lights on all day, Hostel North 2nd floor', 'resolved', { resolution_note: 'Rewired the corridor switch and added a timer.', resolved_by: PERSONAS[2].id, resolved_at: ago(6) }),
    issue(4, 10, 'furniture', 'Broken chairs in reading room', 'verified', { resolution_note: 'Replaced 6 chairs from store.', resolved_by: PERSONAS[2].id, resolved_at: ago(100), verified_by: PERSONAS[7].id, verified_at: ago(90), created_at: ago(200) }),
    issue(5, 16, 'sanitation', 'Accessible toilet door lock broken', 'reported', { confidential: true, reporter: PERSONAS[5].id, priority: 'high', due_at: ago(-20) }),
  ];
  const issue_events: IssueEvent[] = [];
  let ev = 0;
  for (const i of issues) {
    issue_events.push({ id: ++ev, org_id: ORG, issue_id: i.id, actor: i.reporter, kind: 'reported', note: '', at: i.created_at });
    if (i.status !== 'reported') issue_events.push({ id: ++ev, org_id: ORG, issue_id: i.id, actor: PERSONAS[1].id, kind: 'assigned', note: '', at: i.created_at });
    if (i.resolved_at) issue_events.push({ id: ++ev, org_id: ORG, issue_id: i.id, actor: i.resolved_by, kind: 'resolved', note: i.resolution_note, at: i.resolved_at });
    if (i.verified_at) issue_events.push({ id: ++ev, org_id: ORG, issue_id: i.id, actor: i.verified_by, kind: 'verified', note: '', at: i.verified_at });
  }

  const missions: Mission[] = [
    { id: uid(0x9001), org_id: ORG, title: 'Switch-off audit', brief: 'Count rooms with lights or fans left on after 6 pm for two weeks. Record time, room and what was on.', theme: 'energy', site_id: S(1), points: 40, starts_on: day(new Date(now.getTime() - 5 * 864e5)), ends_on: day(new Date(now.getTime() + 9 * 864e5)), max_team_size: 4, created_by: PERSONAS[3].id },
    { id: uid(0x9002), org_id: ORG, title: 'Leak hunt', brief: 'Find and photograph every dripping tap and running cistern. Each verified leak is reported to Campus Care.', theme: 'water', site_id: null, points: 30, starts_on: day(now), ends_on: day(new Date(now.getTime() + 21 * 864e5)), max_team_size: 3, created_by: PERSONAS[3].id },
    { id: uid(0x9003), org_id: ORG, title: 'Step-free map', brief: 'Walk every route between teaching spaces and mark where a wheelchair user would be stopped.', theme: 'accessibility', site_id: null, points: 50, starts_on: day(now), ends_on: day(new Date(now.getTime() + 30 * 864e5)), max_team_size: 5, created_by: PERSONAS[3].id },
  ];
  const teams: Team[] = [{ id: uid(0x9101), org_id: ORG, mission_id: uid(0x9001), name: 'Watts Up', created_by: PERSONAS[5].id }];
  const team_members: TeamMember[] = [{ team_id: uid(0x9101), org_id: ORG, user_id: PERSONAS[5].id }];
  const tasks: Task[] = [
    { id: uid(0x9201), org_id: ORG, team_id: uid(0x9101), title: 'Make a tally sheet for each floor', status: 'done', assignee: PERSONAS[5].id, due_on: null },
    { id: uid(0x9202), org_id: ORG, team_id: uid(0x9101), title: 'Walk Academic Block A at 6:30 pm, week 1', status: 'doing', assignee: PERSONAS[5].id, due_on: null },
    { id: uid(0x9203), org_id: ORG, team_id: uid(0x9101), title: 'Walk Academic Block A at 6:30 pm, week 2', status: 'todo', assignee: null, due_on: null },
  ];
  const submissions: Submission[] = [
    { id: uid(0x9301), org_id: ORG, team_id: uid(0x9101), summary: 'Week 1: 14 of 22 rooms had lights on after 6:30 pm on at least three evenings; A-201 every evening.', evidence_id: null, measured_value: 14, measured_unit: 'rooms', status: 'submitted', submitted_by: PERSONAS[5].id, reviewed_by: null, feedback: '', awarded_points: null, created_at: ago(20) },
  ];

  return {
    version: 1, seededAt: iso(now), organizations: [org], memberships, sites, space_bookings: bookings, service_requirements: services,
    issues, issue_events, evidence: [], readings, missions, teams, team_members, tasks, submissions, candidates, scenarios, budgets,
    budget_reservations: [], plans: [], projects: [], audit_log: [], seq: 100,
  };
}
