// Row shapes as returned by the database (snake_case, as in the migrations).

export type Role = 'admin' | 'facility_manager' | 'facility_staff' | 'teacher' | 'student' | 'finance' | 'verifier' | 'researcher';

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Administrator', facility_manager: 'Facility manager', facility_staff: 'Facility staff', teacher: 'Teacher',
  student: 'Student', finance: 'Finance officer', verifier: 'Independent verifier', researcher: 'Researcher',
};

/** Mirrors app.role_capabilities in 20261228000100_core.sql. */
export const CAPABILITIES: Record<Role, string[]> = {
  admin: ['org.manage', 'member.manage', 'site.manage', 'service.manage', 'issue.assign', 'issue.verify', 'evidence.upload', 'evidence.confirm', 'plan.create', 'plan.approve', 'budget.manage', 'project.manage', 'project.verify', 'mission.manage', 'space.book', 'audit.read', 'research.run'],
  facility_manager: ['site.manage', 'service.manage', 'issue.assign', 'issue.resolve', 'issue.verify', 'evidence.upload', 'evidence.confirm', 'plan.create', 'project.manage', 'space.book', 'research.run'],
  facility_staff: ['issue.resolve', 'evidence.upload', 'evidence.confirm', 'project.complete'],
  teacher: ['mission.manage', 'space.book', 'evidence.upload'],
  student: ['mission.join', 'evidence.upload'],
  finance: ['plan.approve', 'budget.manage', 'audit.read'],
  verifier: ['issue.verify', 'evidence.verify', 'project.verify', 'audit.read'],
  researcher: ['plan.create', 'research.run'],
};

export interface Organization { id: string; name: string; kind: string; state: string; is_demo: boolean; evidence_quota: number }
export interface Membership { org_id: string; user_id: string; roles: Role[]; display_name: string; active: boolean }

export type SiteKind = 'campus' | 'zone' | 'building' | 'floor' | 'classroom' | 'lab' | 'library' | 'office' | 'hostel' | 'canteen' | 'toilet' | 'outdoor' | 'plant' | 'other';
export interface Geom { x: number; y: number; w: number; h: number }
export interface Site {
  id: string; org_id: string; parent_id: string | null; kind: SiteKind; name: string; code: string; path: string;
  geom: Partial<Geom>; capacity: number | null; area_m2: number | null; accessible: boolean | null; bookable: boolean;
  essential: boolean; attrs: Record<string, unknown>; active: boolean;
}

export type BookingKind = 'teaching' | 'exam' | 'lab' | 'event' | 'maintenance' | 'closure';
export interface Booking { id: string; org_id: string; site_id: string; starts_at: string; ends_at: string; purpose: string; kind: BookingKind; booked_by: string }

export type ServiceCategory = 'teaching' | 'laboratory' | 'library' | 'accessibility' | 'water' | 'sanitation' | 'safety' | 'power';
export interface ServiceRequirement {
  id: string; org_id: string; site_id: string | null; category: ServiceCategory; name: string; metric: string; unit: string;
  baseline: number | null; floor: number; current_value: number | null; protected: boolean; source: string; checked_at: string | null;
}

export type IssueStatus = 'reported' | 'assigned' | 'resolved' | 'verified' | 'reopened' | 'closed';
export type IssueCategory = 'electrical' | 'water' | 'sanitation' | 'accessibility' | 'safety' | 'furniture' | 'cleanliness' | 'waste' | 'other';
export interface Issue {
  id: string; org_id: string; site_id: string; category: IssueCategory; title: string; description: string;
  priority: 'low' | 'normal' | 'high' | 'urgent'; status: IssueStatus; confidential: boolean; photo_id: string | null;
  reporter: string | null; assignee: string | null; due_at: string | null; resolution_note: string; resolved_by: string | null;
  resolved_at: string | null; verified_by: string | null; verified_at: string | null; created_at: string; overdue: boolean;
}
export interface IssueEvent { id: number; org_id: string; issue_id: string; actor: string | null; kind: string; note: string; at: string }

export type EvidenceStatus = 'uploaded' | 'confirmed' | 'verified' | 'rejected';
export interface Evidence {
  id: string; org_id: string; site_id: string | null; kind: 'bill' | 'photo' | 'meter' | 'document' | 'certificate';
  storage_path: string; sha256: string; bytes: number; mime: string; status: EvidenceStatus; ocr: Record<string, unknown>;
  fields: Record<string, unknown>; note: string; submitted_by: string; confirmed_by: string | null; verified_by: string | null; created_at: string;
}

export type Resource = 'electricity_kwh' | 'water_kl' | 'diesel_l' | 'lpg_kg' | 'solar_kwh' | 'waste_kg';
export interface Reading {
  id: string; org_id: string; site_id: string; resource: Resource; period_start: string; period_end: string; value: number | null;
  quality: 'measured' | 'estimated' | 'unavailable'; cost_inr: number | null; evidence_id: string | null;
  status: 'submitted' | 'verified' | 'rejected'; submitted_by: string; verified_by: string | null; created_at: string;
}

export interface Mission {
  id: string; org_id: string; title: string; brief: string; theme: 'energy' | 'water' | 'waste' | 'biodiversity' | 'accessibility' | 'awareness';
  site_id: string | null; points: number; starts_on: string; ends_on: string; max_team_size: number; created_by: string;
}
export interface Team { id: string; org_id: string; mission_id: string; name: string; created_by: string }
export interface TeamMember { team_id: string; org_id: string; user_id: string }
export interface Task { id: string; org_id: string; team_id: string; title: string; status: 'todo' | 'doing' | 'done'; assignee: string | null; due_on: string | null }
export interface Submission {
  id: string; org_id: string; team_id: string; summary: string; evidence_id: string | null; measured_value: number | null; measured_unit: string;
  status: 'submitted' | 'accepted' | 'returned'; submitted_by: string; reviewed_by: string | null; feedback: string; awarded_points: number | null; created_at: string;
}

export interface Candidate {
  id: string; org_id: string; site_id: string | null; title: string; category: string; exclusive_group: string; capital: number;
  annual_benefit: number; annual_om: number; downside_factor: number; staff_hours: number; kwh_year: number; water_kl_year: number;
  service_effects: Record<string, number>; depends_on: string[]; mandatory: boolean; evidence_status: 'estimated' | 'quoted' | 'measured' | 'verified';
  status: 'draft' | 'ready' | 'retired'; created_by: string;
}
export interface Scenario {
  id: string; org_id: string; name: string; budget: number | null; staff_hours: number | null; max_projects: number | null;
  discount_rate: number; years: number; benefit_factor: number; include_service_rules: boolean; created_by: string;
}
export interface Budget { id: string; org_id: string; name: string; fiscal_year: string; amount: number }
export interface Reservation { id: string; org_id: string; budget_id: string; plan_id: string; amount: number }
export interface Plan {
  id: string; org_id: string; scenario_id: string; inputs_hash: string; selected: string[]; solver: string;
  solver_status: 'optimal' | 'feasible' | 'enumerated'; capital: number; staff_hours: number; npv: number; npv_downside: number;
  checks: Record<string, unknown>; status: 'submitted' | 'approved' | 'rejected'; submitted_by: string; decided_by: string | null;
  decision_note: string; budget_id: string | null; created_at: string;
}
export type ProjectStatus = 'planned' | 'in_progress' | 'completed' | 'verified' | 'returned';
export interface Project {
  id: string; org_id: string; plan_id: string | null; candidate_id: string | null; site_id: string | null; title: string; category: string;
  budget_amount: number; projected: Record<string, unknown>; status: ProjectStatus; owner: string | null; start_on: string | null; due_on: string | null;
  completion_note: string; completed_by: string | null; verified_by: string | null; verification_note: string;
}
export interface AuditRow { id: number; org_id: string; actor: string | null; action: string; object_type: string; object_id: string; summary: string; at: string }

export interface Tables {
  organizations: Organization; memberships: Membership; sites: Site; space_bookings: Booking; service_requirements: ServiceRequirement;
  issue_board: Issue; issue_events: IssueEvent; evidence: Evidence; readings: Reading; missions: Mission; teams: Team;
  team_members: TeamMember; tasks: Task; submissions: Submission; candidates: Candidate; scenarios: Scenario; budgets: Budget;
  budget_reservations: Reservation; plans: Plan; projects: Project; audit_log: AuditRow;
}
export type TableName = keyof Tables;

/** Rows a client may create directly (the database's insert guards still apply). */
export interface Inserts {
  issues: { id: string; org_id: string; site_id: string; category: IssueCategory; title: string; description?: string; priority?: Issue['priority']; confidential?: boolean; photo_id?: string | null };
  evidence: { id: string; org_id: string; site_id?: string | null; kind: Evidence['kind']; storage_path: string; sha256: string; bytes: number; mime: string; ocr?: Record<string, unknown> };
  readings: { id: string; org_id: string; site_id: string; resource: Resource; period_start: string; period_end: string; value: number | null; quality: Reading['quality']; cost_inr?: number | null; evidence_id?: string | null };
  space_bookings: { id?: string; org_id: string; site_id: string; starts_at: string; ends_at: string; purpose: string; kind: BookingKind };
  missions: { org_id: string; title: string; brief: string; theme: Mission['theme']; site_id?: string | null; points: number; ends_on: string; max_team_size: number };
  teams: { id?: string; org_id: string; mission_id: string; name: string };
  tasks: { org_id: string; team_id: string; title: string; due_on?: string | null };
  submissions: { id: string; org_id: string; team_id: string; summary: string; evidence_id?: string | null; measured_value?: number | null; measured_unit?: string };
  candidates: Omit<Candidate, 'id' | 'created_by'> & { id?: string };
  scenarios: Omit<Scenario, 'id' | 'created_by'> & { id?: string };
  budgets: Omit<Budget, 'id'> & { id?: string };
}

/** Workflow functions (names and arguments match the SQL functions). */
export interface Rpcs {
  assign_issue: { p_issue: string; p_assignee: string; p_note?: string };
  resolve_issue: { p_issue: string; p_note: string };
  verify_issue: { p_issue: string; p_accept: boolean; p_note?: string };
  confirm_evidence: { p_evidence: string; p_fields: Record<string, unknown>; p_site?: string | null };
  verify_evidence: { p_evidence: string; p_accept: boolean; p_note?: string };
  join_team: { p_team: string };
  set_task_status: { p_task: string; p_status: Task['status'] };
  review_submission: { p_submission: string; p_accept: boolean; p_feedback: string; p_points?: number | null };
  planning_snapshot: { p_scenario: string };
  submit_plan: { p_scenario: string; p_selected: string[]; p_inputs_hash: string; p_solver: string; p_solver_status: Plan['solver_status']; p_claimed_npv: number };
  decide_plan: { p_plan: string; p_approve: boolean; p_budget: string | null; p_note: string };
  update_project: { p_project: string; p_status: 'planned' | 'in_progress'; p_start: string | null; p_due: string | null; p_owner?: string | null };
  complete_project: { p_project: string; p_note: string };
  verify_project: { p_project: string; p_accept: boolean; p_note: string };
  create_organization: { p_name: string; p_kind?: string; p_display_name?: string };
  create_invitation: { p_org: string; p_email: string; p_roles: Role[] };
  accept_invitation: { p_token: string; p_display_name?: string };
  set_member_roles: { p_org: string; p_user: string; p_roles: Role[]; p_active?: boolean };
}
export type RpcName = keyof Rpcs;

export interface Identity { userId: string; orgId: string; roles: Role[]; displayName: string; email: string | null }

export function can(roles: Role[], cap: string) {
  return roles.some((r) => CAPABILITIES[r].includes(cap));
}
