import { describe, expect, it } from 'vitest';
import { suggestFields } from './ocr';

describe('suggestFields', () => {
  it('reads units, amount and period from fictional bill text', () => {
    const s = suggestFields('RIVERBEND POWER (fictional)\nMeter No: RB-00417\nBill period 01/04/2026 to 30/04/2026\nUnits consumed: 4,812\nNet amount payable Rs 45,230.50');
    expect(s).toEqual({ resource: 'electricity_kwh', value: 4812, cost_inr: 45230.5, period_start: '2026-04-01', period_end: '2026-04-30', meter: 'RB-00417' });
  });
  it('recognises water volumes', () => {
    expect(suggestFields('Consumption 132 KL this month').resource).toBe('water_kl');
  });
  it('returns nothing it cannot find', () => {
    expect(suggestFields('blurry photo')).toEqual({});
  });
  it('ignores impossible dates', () => {
    expect(suggestFields('period 45/13/2026 to 50/14/2026').period_start).toBeUndefined();
  });
});
