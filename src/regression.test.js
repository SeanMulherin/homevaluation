import { describe, expect, it } from 'vitest';
import { FACTORS, REGRESSION_PRICE_LIMIT, defaultModelFactors, factorAvailability, factorPlot, factorValue, fitNeighborhoodModel, isRegressionPriceEligible, neighborhoodHomes, predictHome } from './regression';
import { dashboardDataFromApi } from './api';
import snapshot from './default-analysis.json';
import synthetic from './test-fixtures/analysis-contract.synthetic.json';

function fixture(n = 40) {
  return Array.from({ length: n }, (_, i) => {
    const home = { id: `home-${i}`, fullAddress: `${i} Test St`, sqft: 1200 + (i * 137) % 1700, beds: 1 + (i % 5), baths: 1 + ((i * 7) % 5) / 2, acres: 0.1 + ((i * 3) % 11) / 10, yearBuilt: 1950 + ((i * 13) % 70), status: i % 2 ? 'Active' : 'Inactive', distance: 0.1 + (i % 7) / 10 };
    home.price = 50000 + 170 * home.sqft + 14000 * home.beds + 22000 * home.baths + 90000 * home.acres + 1500 * (home.yearBuilt - 1900) + (i % 2) * 19000;
    return home;
  });
}
const keys = FACTORS.slice(0, 6).map(({ key }) => key);

describe('neighborhood OLS', () => {
  it('matches R predict.lm for a new listing at the observed subject characteristics', () => {
    const dashboard = dashboardDataFromApi(synthetic, 'Subject');
    const model = fitNeighborhoodModel(dashboard.neighborhood.listings, keys);
    const prediction = predictHome(model, dashboard.subject.regressionFacts);
    // R predict(lm(price ~ square_footage + bedrooms + bathrooms + lot_size +
    // year_built + status, listings), subject, interval = 'prediction')
    expect(prediction.value).toBeCloseTo(556157.26070002, 5);
    expect(prediction.interval.low).toBeCloseTo(513278.88942947, 5);
    expect(prediction.interval.high).toBeCloseTo(599035.63197058, 5);
  });

  it('uses new-observation variance and withholds intervals outside model support', () => {
    const homes = fixture(12);
    const model = fitNeighborhoodModel(homes, ['sqft']);
    const center = model.factors[0].center;
    const atCenter = predictHome(model, { sqft: center });
    // At the mean, leverage = 1/n, and qt(0.975, 10) = 2.22813885196494.
    const radius = 2.22813885196494 * Math.sqrt(model.residualVariance * (1 + 1 / homes.length));
    expect(atCenter.interval.high - atCenter.value).toBeCloseTo(radius, 5);
    expect(predictHome(model, { sqft: 10000 }).interval).toBeNull();
    const capped = homes.map((home, i) => ({ ...home, price: i % 2 ? 2000000 : 1500000 }));
    expect(predictHome(fitNeighborhoodModel(capped, ['sqft']), { sqft: center }).interval).toBeNull();
  });

  it('recovers a known multiple regression in original dollar units', () => {
    const homes = fixture();
    const model = fitNeighborhoodModel(homes, keys);
    expect(model.ok).toBe(true);
    const expected = { sqft: 170, beds: 14000, baths: 22000, acres: 90000, yearBuilt: 1500, active: 19000 };
    for (const coefficient of model.coefficients) expect(coefficient.value).toBeCloseTo(expected[coefficient.key], 5);
    expect(model.intercept).toBeCloseTo(50000 - 1500 * 1900, 4);
    expect(model.rmse).toBeLessThan(1e-6);
    expect(model.looRmse).toBeLessThan(1e-6);
    expect(model.rSquared).toBeCloseTo(1);
    expect(predictHome(model, homes[5]).value).toBeCloseTo(homes[5].price, 5);
  });

  it('excludes listings above the price limit from fitting and plots while preserving reported prices', () => {
    const normal = Array.from({ length: 200 }, (_, i) => {
      const beds = 1 + (i % 5);
      return { id: `normal-${i}`, fullAddress: `${i} Normal St`, beds, price: 250000 + beds * 150000 + (i % 7) * 5000 };
    });
    normal[0] = { ...normal[0], price: REGRESSION_PRICE_LIMIT };
    const luxury = Array.from({ length: 18 }, (_, i) => ({
      id: `luxury-${i}`, fullAddress: `${i} Luxury St`, beds: 5, price: 12000000 + i * 100000,
    }));
    const homes = [...normal, ...luxury];
    const reportedPrices = homes.map(({ price }) => price);
    const subject = { beds: 1 };
    const model = fitNeighborhoodModel(homes, ['beds']);
    const prediction = predictHome(model, subject);
    const plot = factorPlot(homes, subject, 585000, FACTORS.find(({ key }) => key === 'beds'), model);

    expect(isRegressionPriceEligible(REGRESSION_PRICE_LIMIT - 1)).toBe(true);
    expect(isRegressionPriceEligible(REGRESSION_PRICE_LIMIT)).toBe(true);
    expect(isRegressionPriceEligible(REGRESSION_PRICE_LIMIT + 1)).toBe(false);
    expect(isRegressionPriceEligible(0)).toBe(false);
    expect(model).toMatchObject({ ok: true, priceLimit: REGRESSION_PRICE_LIMIT, eligibleCount: 200, excludedPriceCount: 18, n: 200 });
    expect(prediction.value).toBeGreaterThan(0);
    expect(homes.map(({ price }) => price)).toEqual(reportedPrices);
    expect(model.rows).toEqual(normal);
    expect(plot.points).toHaveLength(normal.length);
    expect(plot.points.some(({ id }) => id.startsWith('luxury-'))).toBe(false);
    expect(Math.max(...plot.points.map(({ y }) => y))).toBe(REGRESSION_PRICE_LIMIT);
    expect(plot.line).toHaveLength(2);
    expect(plot.line.every(({ y }) => Number.isFinite(y) && y > 0)).toBe(true);
    expect(plot.fittedPoint.y).toBeCloseTo(prediction.value);
  });

  it('computes leave-one-out error equal to explicitly refitting each held-out home', () => {
    const homes = fixture(20).map((home, i) => ({ ...home, price: home.price + Math.sin(i) * 23000 }));
    const model = fitNeighborhoodModel(homes, ['sqft', 'yearBuilt', 'active']);
    const errors = homes.map((home, i) => {
      const fit = fitNeighborhoodModel(homes.filter((_, j) => i !== j), ['sqft', 'yearBuilt', 'active']);
      return (home.price - predictHome(fit, home).value) ** 2;
    });
    expect(model.looRmse).toBeCloseTo(Math.sqrt(errors.reduce((a, b) => a + b, 0) / errors.length), 5);
  });

  it('uses real snapshot availability and chooses a subject-compatible default fit', () => {
    const dashboard = dashboardDataFromApi(snapshot, 'fallback');
    const homes = neighborhoodHomes(dashboard.comparables, dashboard.subject).rows;
    const availability = factorAvailability(homes);
    expect(availability.find(({ key }) => key === 'acres').reason).toBe('Not reported');
    expect(availability.find(({ key }) => key === 'baths').reason).toBe('No variation');
    const comparableDefaults = availability.filter(({ defaultSelected }) => defaultSelected).map(({ key }) => key);
    expect(comparableDefaults).toEqual(['sqft', 'beds', 'yearBuilt', 'active']);
    const selected = defaultModelFactors(homes, dashboard.subject.regressionFacts);
    expect(selected).toEqual(['yearBuilt']);
    const model = fitNeighborhoodModel(homes, selected);
    expect(model.ok).toBe(true);
    expect(model.n).toBe(15);
    const prediction = predictHome(model, dashboard.subject.regressionFacts);
    expect(prediction.value).toBeGreaterThan(0);
    expect(prediction.missing).toEqual([]);
    expect(prediction.outside).toContain('Year built');
    const unsupported = predictHome(fitNeighborhoodModel(homes, comparableDefaults), dashboard.subject.regressionFacts);
    expect(unsupported.value).toBeNull();
    expect(unsupported.missing).toContain('Square footage');
  });

  it('keeps null missing, studio zero valid, and unknown status separate', () => {
    expect(factorValue({ beds: 0 }, 'beds')).toBe(0);
    expect(factorValue({ beds: null }, 'beds')).toBeNull();
    expect(factorValue({ sqft: 0 }, 'sqft')).toBeNull();
    expect(factorValue({ status: ' ACTIVE ' }, 'active')).toBe(1);
    expect(factorValue({ status: 'Inactive' }, 'active')).toBe(0);
    expect(factorValue({ status: 'Sold' }, 'active')).toBeNull();
    const homes = fixture(16).map((home, i) => i < 3 ? { ...home, status: 'Unknown' } : home);
    expect(fitNeighborhoodModel(homes, ['sqft', 'active']).missingCount).toBe(3);
  });

  it('omits unavailable and constant factors, and handles collinearity explicitly', () => {
    const homes = fixture(20).map((home) => ({ ...home, beds: home.sqft / 1000, baths: 2, acres: null }));
    const model = fitNeighborhoodModel(homes, ['sqft', 'beds', 'baths', 'acres']);
    expect(model.ok).toBe(true);
    expect(model.factors.map(({ key }) => key)).toEqual(['sqft']);
    expect(model.omitted.map(({ key }) => key)).toEqual(['baths', 'acres', 'beds']);
    expect(model.omitted.at(-1).reason).toContain('Redundant');
  });

  it('requires enough complete homes and residual degrees of freedom', () => {
    expect(fitNeighborhoodModel(fixture(7), ['sqft']).ok).toBe(false);
    expect(fitNeighborhoodModel(fixture(8), keys).ok).toBe(false);
    const model = fitNeighborhoodModel(fixture(20).map((home, i) => i > 5 ? { ...home, acres: null } : home), ['sqft', 'acres']);
    expect(model.ok).toBe(false);
    expect(model.missingCount).toBe(14);
    expect(fitNeighborhoodModel(fixture(), []).ok).toBe(false);
  });

  it('returns no R squared for a constant outcome', () => {
    const model = fitNeighborhoodModel(fixture().map((home) => ({ ...home, price: 500000 })), ['sqft']);
    expect(model.ok).toBe(true);
    expect(model.rSquared).toBeNull();
    expect(model.adjustedRSquared).toBeNull();
  });

  it('excludes the subject and duplicate homes while preserving apartment identities', () => {
    const homes = [
      { id: 'subject', fullAddress: '10 Main St, Apt 1', price: 600000 },
      { fullAddress: '10 Main St #1', price: 600000 },
      { id: 'unit2', fullAddress: '10 Main St, Apt 2', price: 650000, lastSeenDate: '2026-01-01' },
      { id: 'unit2', fullAddress: '10 Main St, Apt 2', price: 620000, lastSeenDate: '2026-02-01' },
      { id: 'unit3', fullAddress: '10 Main St, Apt 3', price: 710000 },
      { fullAddress: ' 10 MAIN ST, Apt 3 ', price: 710000 },
      { fullAddress: '11 Main St', price: null },
    ];
    const cleaned = neighborhoodHomes(homes, { address: '10 Main St, Apt 1' });
    expect(cleaned.rows.map(({ price }) => price)).toEqual([620000, 710000]);
    expect(cleaned.excluded).toEqual({ subject: 2, duplicates: 2, price: 1 });
  });

  it('plots the same subject-specific OLS fit and residual used by the price panel', () => {
    const homes = fixture();
    const model = fitNeighborhoodModel(homes, keys);
    const subject = { ...homes[0], sqft: 9000 };
    const plot = factorPlot(homes, subject, 750000, FACTORS[0], model);
    expect(plot.points.map(({ y }) => y)).toEqual(homes.map(({ price }) => price));
    expect(plot.subjectPoint).toMatchObject({ x: 9000, y: 750000, isSubject: true });
    for (const point of plot.line) {
      const expected = model.intercept + model.coefficients.reduce((sum, c) => sum + c.value * (c.key === 'sqft' ? point.x : factorValue(subject, c.key)), 0);
      expect(point.y).toBeCloseTo(expected);
    }
    expect(plot.fittedPoint.y).toBeCloseTo(predictHome(model, subject).value);
    expect(plot.residual).toEqual([{ x: 9000, y: plot.fittedPoint.y }, { x: 9000, y: 750000 }]);
    const missingAcres = factorPlot(homes, { ...subject, acres: null }, 750000, FACTORS[3], model);
    expect(missingAcres.subjectPoint).toBeNull();
    expect(missingAcres.line).toEqual([]);
    const noPrice = factorPlot(homes, subject, -1, FACTORS[0], model);
    expect(noPrice.subjectPoint).toBeNull();
    expect(noPrice.residual).toEqual([]);
  });
});
