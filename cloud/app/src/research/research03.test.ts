import { describe, expect, it } from 'vitest';
import { reproduceAll } from './research03';

describe('Research 03 browser reproduction', () => {
  it('matches every cell of the committed results, sensitivity, portfolios and challenge tables', () => {
    const { checks } = reproduceAll();
    const bad = checks.filter((c) => !c.ok);
    expect(bad.slice(0, 10)).toEqual([]);
    expect(checks.length).toBeGreaterThan(500);
    const tables = new Set(checks.map((c) => c.table));
    expect([...tables].sort()).toEqual(['challenge', 'portfolios', 'results', 'sensitivity']);
  });
  it('reproduces the headline findings', () => {
    const { checks } = reproduceAll();
    const cell = (row: string, field: string) => checks.find((c) => c.table === 'portfolios' && c.row === row && c.field === field)!.computed;
    expect(cell('200000/4/False/NPV', 'items')).toBe('1 2 14 20');
    expect(cell('200000/4/False/payback_first', 'items')).toBe('1 2 3 17');
    expect(cell('200000/4/False/NPV', 'feasible')).toBe('5763');
  });
});
