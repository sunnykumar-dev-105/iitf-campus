import { describe, expect, it } from 'vitest';
import { evaluate, solve, diagnose, switchingPoint, type PlanInputs } from './planner';
import fixture from './fixtures/reference_cases.json';

interface Case { name: string; objective: 'npv' | 'robust'; inputs: PlanInputs; reference_status: string; reference_ids?: string[]; reference_npv?: number; reference_npv_downside?: number }
const cases = (fixture as { cases: Case[] }).cases;

describe('browser planner vs OR-Tools CP-SAT reference', () => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const r = solve(c.inputs, { objective: c.objective, timeLimitMs: 20000 });
    if (c.reference_status === 'INFEASIBLE') {
      expect(r.status).toBe('infeasible');
      return;
    }
    expect(c.reference_status).toBe('OPTIMAL');
    expect(r.status).toBe('optimal');
    const ref = evaluate(c.inputs, c.reference_ids!);
    expect(ref.feasible).toBe(true);
    // Same NPV computation as the Python reference (to the paisa).
    expect(ref.npv).toBeCloseTo(c.reference_npv!, 2);
    expect(ref.npv_downside).toBeCloseTo(c.reference_npv_downside!, 2);
    const score = (e: { npv: number; npv_downside: number }) => (c.objective === 'robust' ? Math.min(e.npv, e.npv_downside) : e.npv);
    // Same optimal objective (CP-SAT works on values scaled to paise, so allow 1 rupee).
    expect(Math.abs(score(r.evaluation!) - score(ref))).toBeLessThanOrEqual(1);
  });
});

const example: PlanInputs = {
  scenario: { budget: 1000000, staff_hours: null, max_projects: null, rate: 0.08, years: 10, benefit_factor: 1, include_service_rules: true },
  rules: [{ id: 'access', name: 'Step-free route to Chemistry Lab 2', baseline: 0, floor: 1 }],
  options: [
    { id: 'ramp', title: 'Ramp', capital: 300000, annual_benefit: 0, annual_om: 0, downside_factor: 1, staff: 0, group: '', mandatory: false, depends_on: [], service: { access: 1 } },
    { id: 'led', title: 'LED', capital: 250000, annual_benefit: 90000, annual_om: 0, downside_factor: 0.75, staff: 0, group: '', mandatory: false, depends_on: [], service: {} },
    { id: 'solar', title: 'Solar', capital: 450000, annual_benefit: 110000, annual_om: 5000, downside_factor: 0.75, staff: 0, group: '', mandatory: false, depends_on: [], service: {} },
  ],
};

describe('planner behaviour', () => {
  it('protects the service even though the ramp has no financial return', () => {
    const r = solve(example);
    expect(r.status).toBe('optimal');
    expect(r.ids).toContain('ramp');
  });
  it('diagnoses infeasibility and finds the minimum budget', () => {
    const tight = { ...example, scenario: { ...example.scenario, budget: 200000 } };
    expect(solve(tight).status).toBe('infeasible');
    const d = diagnose(tight);
    expect(d.minimumBudget).toBe(300000);
    expect(d.groups.find((g) => g.group === 'budget')!.fixes).toBe(true);
    expect(d.groups.find((g) => g.group === 'service:access')!.fixes).toBe(true);
  });
  it('reports a switching point for a chosen measure and none for a protected one', () => {
    const sp = switchingPoint(example, 'led');
    expect(sp).not.toBeNull();
    expect(sp!).toBeGreaterThan(0);
    expect(sp!).toBeLessThan(1);
    expect(switchingPoint(example, 'ramp')).toBeNull();
  });
  it('never claims optimality when stopped early', () => {
    const big: PlanInputs = { ...example, rules: [], scenario: { ...example.scenario, budget: 200000 },
      options: Array.from({ length: 40 }, (_, i) => ({ id: `m${i}`, title: `m${i}`, capital: 10000 + i * 997, annual_benefit: 3000 + ((i * 7919) % 5000), annual_om: 0, downside_factor: 1, staff: 0, group: '', mandatory: false, depends_on: [], service: {} })) };
    const r = solve(big, { nodeLimit: 50 });
    expect(r.nodes).toBeGreaterThan(50);
    expect(r.status === 'feasible' || r.status === 'stopped').toBe(true);
  });
});
