import { describe, expect, it } from 'vitest';
import {
  comparableDealAssessment,
  median,
  indexedHistory,
  marketChange,
  summarizeComparables,
  sliceHistory,
  weightedComparableValue,
} from './analytics';

describe('housing analytics', () => {
  it('calculates medians for odd and even arrays', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it('weights closer comparable properties more heavily', () => {
    const value = weightedComparableValue([
      { price: 600000, fit: 0.95, distance: 0.2 },
      { price: 1000000, fit: 0.95, distance: 2.0 },
    ]);
    expect(value).toBeLessThan(800000);
  });

  it('calculates a size-adjusted discount from nearby comparables', () => {
    const assessment = comparableDealAssessment([
      { price: 600000, sqft: 2000, fit: 0.9, distance: 0.2 },
      { price: 720000, sqft: 2400, fit: 0.85, distance: 0.3 },
      { price: 540000, sqft: 1800, fit: 0.8, distance: 0.4 },
      { price: 660000, sqft: 2200, fit: 0.75, distance: 0.5 },
    ], 600000, 2200);

    expect(assessment.expectedValue).toBeCloseTo(660000);
    expect(assessment.discountPercent).toBeCloseTo(9.09, 1);
    expect(assessment.dollarGap).toBeCloseTo(60000);
    expect(assessment.adjustedForSize).toBe(true);
    expect(assessment.quality).toBe('Medium');
  });
});

describe('comparable data quality', () => {
  it('does not give missing distances or fit scores more influence', () => {
    const data = [500000, 500000, 800000].map((price, i) => ({
      price, sqft: 1850, distance: i === 2 ? null : 0.5, fit: 0.9,
    }));
    expect(weightedComparableValue(data)).toBeCloseTo(600000);
    expect(comparableDealAssessment(data, 550000, 1850)).toMatchObject({
      usesFit: true, usesDistance: false, quality: 'Low', adjustedForSize: true,
    });
    data[0].fit = null;
    const deal = comparableDealAssessment(data, 550000, 1850);
    expect(deal.expectedValue).toBeCloseTo(600000);
    expect(deal.discountPercent).toBeCloseTo(8.33333);
    expect(deal.usesFit).toBe(false);
    expect(summarizeComparables(data, null, 1850)).toMatchObject({
      weightedValue: 600000, differenceFromMedian: null, subjectPpsf: null,
    });
  });

  it('requires three distinct listings before quoting a discount', () => {
    const copies = Array.from({ length: 8 }, () => ({ id: 'A', price: 500000, fit: 0.95, distance: 0.1, sqft: 1800 }));
    expect(summarizeComparables(copies, 510000, 1800).count).toBe(1);
    expect(comparableDealAssessment(copies, 560000, 1800)).toMatchObject({
      count: 1, quality: 'Low', expectedValue: null, dollarGap: null, discountPercent: null,
    });
  });

  it('keeps a valid benchmark while withholding the gap if no active ask is known', () => {
    const homes = [500000, 600000, 700000].map(price => ({ price, sqft: 1800 }));
    expect(comparableDealAssessment(homes, null, 1800)).toMatchObject({
      expectedValue: 600000, dollarGap: null, discountPercent: null,
    });
  });
});

describe('calendar-based market history', () => {
  const history = [
    { iso: '2021-06', city: 300000, bedroom: 310000 },
    { iso: '2021-07', city: 400000, bedroom: 420000 },
    { iso: '2026-06', city: 490000, bedroom: 475000 },
    { iso: '2026-07', city: 500000, bedroom: 480000 },
  ];

  it('requires a matching month five years earlier even with gaps', () => {
    expect(sliceHistory(history, 5)).toEqual(history.slice(1));
    expect(marketChange(history, 5)).toBeCloseTo(25);
    expect(marketChange(history.slice(2), 5)).toBeNull();
    expect(marketChange(history.filter(h => h.iso !== '2021-07'), 5)).toBeNull();
    expect(marketChange([], 5)).toBeNull();
    expect(marketChange([...history, { iso: '2026-08', city: null, bedroom: 490000 }], 5)).toBeCloseTo(25);
  });

  it('never splices one index into the other or fabricates a subject valuation', () => {
    const data = history.map(point => ({ ...point }));
    data[2].bedroom = null;
    const result = indexedHistory(data, 1, 600000);
    expect(result.basis).toBe('bedroom');
    expect(result.rows.map(row => row.subjectIndex)).toEqual([null, 600000]);
    data[3].bedroom = null;
    const city = indexedHistory(data, 'all', 600000);
    expect(city.basis).toBe('city');
    expect(city.rows.map(row => row.subjectIndex)).toEqual([360000, 480000, 588000, 600000]);
    const absent = indexedHistory(data, 'all', null);
    expect(absent.basis).toBeNull();
    expect(absent.rows.every(row => row.subjectIndex === null)).toBe(true);
  });
});
