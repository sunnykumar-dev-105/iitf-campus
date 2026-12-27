import type { Candidate, Scenario, ServiceRequirement } from '../data/types';
import type { PlanInputs } from './planner';

/** Same shape as the database's app.snapshot(): the exact inputs a plan is solved on. */
export function buildInputs(s: Scenario, candidates: Candidate[], services: ServiceRequirement[]): PlanInputs {
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return {
    scenario: {
      budget: s.budget === null ? null : Number(s.budget), staff_hours: s.staff_hours, max_projects: s.max_projects,
      rate: Number(s.discount_rate), years: s.years, benefit_factor: Number(s.benefit_factor), include_service_rules: s.include_service_rules,
    },
    options: candidates.filter((c) => c.status === 'ready').sort(byId).map((c) => ({
      id: c.id, title: c.title, capital: Number(c.capital), annual_benefit: Number(c.annual_benefit), annual_om: Number(c.annual_om),
      downside_factor: Number(c.downside_factor), staff: c.staff_hours, group: c.exclusive_group, mandatory: c.mandatory,
      depends_on: c.depends_on, service: Object.fromEntries(Object.entries(c.service_effects).map(([k, v]) => [k, Number(v)])),
      kwh: Number(c.kwh_year), water: Number(c.water_kl_year),
    })),
    rules: s.include_service_rules
      ? services.filter((r) => r.protected).sort(byId).map((r) => ({ id: r.id, name: r.name, baseline: Number(r.baseline ?? 0), floor: Number(r.floor), unit: r.unit }))
      : [],
  };
}

/** Normalises the database's jsonb snapshot (numeric fields may arrive as strings). */
export function fromDbSnapshot(raw: Record<string, any>): PlanInputs {
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const sc = raw.scenario;
  return {
    scenario: { budget: n(sc.budget), staff_hours: n(sc.staff_hours), max_projects: n(sc.max_projects), rate: Number(sc.rate), years: Number(sc.years), benefit_factor: Number(sc.benefit_factor), include_service_rules: !!sc.include_service_rules },
    options: (raw.options ?? []).map((o: any) => ({
      id: o.id, title: o.title, capital: Number(o.capital), annual_benefit: Number(o.annual_benefit), annual_om: Number(o.annual_om),
      downside_factor: Number(o.downside_factor), staff: Number(o.staff), group: o.group ?? '', mandatory: !!o.mandatory,
      depends_on: o.depends_on ?? [], service: Object.fromEntries(Object.entries(o.service ?? {}).map(([k, v]) => [k, Number(v)])),
      kwh: Number(o.kwh ?? 0), water: Number(o.water ?? 0),
    })),
    rules: (raw.rules ?? []).map((r: any) => ({ id: r.id, name: r.name, baseline: Number(r.baseline), floor: Number(r.floor), unit: r.unit ?? '' })),
  };
}

export async function sha256Hex(data: ArrayBuffer | string) {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
