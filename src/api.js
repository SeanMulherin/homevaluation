import { uniqueComparables } from './analytics.js';

const CONFIGURED_ANALYSIS_API_URL = typeof __ANALYSIS_API_URL__ !== 'undefined' ? __ANALYSIS_API_URL__ : null;
export const ANALYSIS_API_URL = CONFIGURED_ANALYSIS_API_URL || '/api/analysis';
export const DASHBOARD_CACHE_TTL_MS = 60 * 60 * 1000;
const ANALYSIS_CACHE_PREFIX = 'housing-market-lab:analysis:v6:';

// Display defaults are not observations: keep missing fields null for regression.
const observedNumber = (value) => {
  if (!['string', 'number'].includes(typeof value) || String(value).trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const positiveNumber = value => {
  const number = observedNumber(value);
  return number > 0 ? number : null;
};

function monthlyHistory(market) {
  const months = new Map();
  for (const [key, series] of [['city', market.sfr_series], ['bedroom', market.bedroom_series]]) {
    for (const point of series || []) {
      const iso = String(point.date || '').slice(0, 7);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(iso)) continue;
      if (!months.has(iso)) {
        const date = new Date(iso + '-01T12:00:00').toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
        months.set(iso, { iso, date, city: null, bedroom: null });
      }
      months.get(iso)[key] = positiveNumber(point.value);
    }
  }
  return [...months.keys()].sort().map(iso => months.get(iso));
}

const locationFromAddress = (address) => {
  const parts = String(address || '').split(',').map((part) => part.trim()).filter(Boolean);
  return parts.length > 1 ? parts.slice(1).join(', ') : '';
};

export const zillowListingUrl = (address) => (
  `https://www.zillow.com/homes/${encodeURIComponent(String(address || '').trim())}_rb/`
);

const displayMonth = (value) => {
  if (!value) return 'Not available';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
};

const analysisCacheKey = (address) => (
  `${ANALYSIS_CACHE_PREFIX}${String(address || '').trim().toLowerCase().replace(/\s+/g, ' ')}`
);

const browserStorage = (storage) => {
  if (storage) return storage;
  if (typeof window === 'undefined') return null;
  return window.localStorage;
};

export function readCachedDashboard(address, storage, now = Date.now()) {
  try {
    const value = browserStorage(storage)?.getItem(analysisCacheKey(address));
    if (!value) return null;
    const record = JSON.parse(value);
    const timestamp = Date.parse(record?.cachedAt);
    if (!Number.isFinite(timestamp) || timestamp > now || now - timestamp >= DASHBOARD_CACHE_TTL_MS) return null;
    const generated = record.dashboard?.freshness?.retrievedAt;
    if (generated && (!Number.isFinite(Date.parse(generated)) || now - Date.parse(generated) >= DASHBOARD_CACHE_TTL_MS)) return null;
    return record.dashboard || null;
  } catch {
    return null;
  }
}

export function writeCachedDashboard(address, dashboard, storage) {
  try {
    browserStorage(storage)?.setItem(
      analysisCacheKey(address),
      JSON.stringify({ cachedAt: new Date().toISOString(), dashboard }),
    );
  } catch {
    // Browser storage is an optional performance enhancement.
  }
}

export function dashboardDataFromApi(payload, requestedAddress) {
  const rawSubject = payload.subject || {};
  const valuation = payload.valuation || {};
  const market = payload.market || {};
  const address = rawSubject.formatted_address || requestedAddress;
  const history = monthlyHistory(market);
  const hasBedroomSeries = history.some(row => row.bedroom != null);
  const lastSfr = history.findLast(row => row.city != null);
  const marketBenchmark = lastSfr?.city ?? positiveNumber(market.sfr_latest_value);
  const marketAsOf = lastSfr ? lastSfr.iso + '-01' : market.sources?.sfr?.latest_date;
  const estimate = valuation.source === 'RentCast AVM' ? positiveNumber(valuation.price) : null;
  const marketFallback = valuation.source === 'Zillow market benchmark' ? positiveNumber(valuation.price) : null;
  const status = String(rawSubject.listing_status || '').trim().toLowerCase();
  const lookup = rawSubject.listing_lookup_status || (status === 'active' ? 'found' : 'unavailable');
  const listingPrice = status === 'active' && lookup === 'found' ? positiveNumber(rawSubject.listing_price) : null;
  const normalizeComparable = (comparable, index) => {
    const street = [comparable.address_line_1, comparable.address_line_2].filter(Boolean).join(', ');
    const fallbackAddress = street && [street, comparable.city, comparable.state, comparable.zip_code].filter(Boolean).join(', ');
    const comparableAddress = comparable.formatted_address || fallbackAddress || `Comparable ${index + 1}`;
    const reported = String(comparable.status || '').trim().toLowerCase();
    const status = reported === 'active' ? 'Active' : reported === 'inactive' ? 'Inactive' : 'Unknown';
    return {
      id: comparable.id || null,
      address: comparableAddress.split(',')[0],
      fullAddress: comparableAddress,
      location: locationFromAddress(comparableAddress),
      status,
      zillowUrl: status.toLowerCase() === 'active' ? zillowListingUrl(comparableAddress) : null,
      price: observedNumber(comparable.price),
      beds: observedNumber(comparable.bedrooms),
      baths: observedNumber(comparable.bathrooms),
      sqft: observedNumber(comparable.square_footage),
      acres: observedNumber(comparable.lot_size) == null ? null : observedNumber(comparable.lot_size) / 43560,
      yearBuilt: observedNumber(comparable.year_built),
      propertyType: comparable.property_type || 'Unknown',
      lastSeenDate: comparable.last_seen_date || null,
      listedDate: comparable.listed_date || null,
      distance: observedNumber(comparable.distance),
      fit: observedNumber(comparable.correlation),
    };
  };
  const regressionComparables = (payload.comparables || []).map(normalizeComparable);
  const neighborhood = payload.neighborhood ? {
    ...payload.neighborhood,
    listings: (payload.neighborhood.listings || []).map(normalizeComparable),
  } : null;

  // The older size-based views need sqft; regression and factor plots retain every row.
  const comparables = uniqueComparables(regressionComparables, { id: rawSubject.id, address })
    .filter(home => home.sqft > 0);
  const squareFeet = positiveNumber(rawSubject.square_footage);
  const lotSqft = positiveNumber(rawSubject.lot_size);
  return {
    subject: {
      id: rawSubject.id || null,
      address,
      regressionFacts: {
        sqft: squareFeet,
        beds: observedNumber(rawSubject.bedrooms),
        baths: observedNumber(rawSubject.bathrooms),
        acres: lotSqft ? lotSqft / 43560 : null,
        yearBuilt: observedNumber(rawSubject.year_built),
        status: rawSubject.listing_status || 'Unknown',
        distance: 0,
      },
      city: rawSubject.city || market.location?.split(',')[0] || '',
      state: rawSubject.state || market.location?.split(',')[1]?.trim() || '',
      zip: rawSubject.zip_code || '',
      propertyType: rawSubject.property_type || 'Unknown',
      estimate,
      low: estimate ? positiveNumber(valuation.price_range_low) : null,
      high: estimate ? positiveNumber(valuation.price_range_high) : null,
      beds: observedNumber(rawSubject.bedrooms),
      baths: observedNumber(rawSubject.bathrooms),
      squareFeet,
      lotSqft,
      acres: lotSqft > 0 ? lotSqft / 43560 : null,
      yearBuilt: observedNumber(rawSubject.year_built),
      lastSalePrice: positiveNumber(rawSubject.last_sale_price),
      lastSaleDate: rawSubject.last_sale_date || 'Not available',
      listingStatus: rawSubject.listing_status || null,
      listingLookupStatus: lookup,
      listingLookupError: rawSubject.listing_lookup_error || null,
      listingPrice,
      listedDate: displayMonth(rawSubject.listed_date),
      listingLastSeenDate: displayMonth(rawSubject.listing_last_seen_date),
      daysOnMarket: observedNumber(rawSubject.days_on_market),
      marketBenchmark,
      marketAsOf: displayMonth(marketAsOf),
      marketFallback,
      marketFallbackAsOf: displayMonth(marketFallback ? valuation.as_of || market.latest_date : null),
      valuationAsOf: displayMonth(estimate ? valuation.retrieved_at || valuation.as_of : null),
      valuationSource: estimate ? 'RentCast AVM' : marketFallback ? 'Zillow market benchmark' : 'Unavailable',
    },
    market: {
      location: market.location || [rawSubject.city, rawSubject.state].filter(Boolean).join(', '),
      primaryLabel: market.primary_label || (hasBedroomSeries ? 'Bedroom segment' : 'Single-family homes'),
      hasBedroomSeries,
      history,
    },
    freshness: {
      retrievedAt: payload.data_freshness?.retrieved_at || null,
      receivedAt: payload.data_freshness?.received_at || null,
      cacheStatus: payload.data_freshness?.cache_status || 'unknown',
      cacheAgeSeconds: payload.data_freshness?.cache_age_seconds ?? null,
      cacheTtlSeconds: payload.data_freshness?.cache_ttl_seconds ?? null,
      metadataAvailable: payload.data_freshness?.metadata_available ?? Boolean(payload.data_freshness?.retrieved_at),
      refreshRequested: payload.data_freshness?.refresh_requested || false,
      valuationRequestedAt: estimate ? valuation.retrieved_at || null : null,
      marketSources: market.sources || null,
    },
    neighborhood,
    comparables,
    regressionComparables,
    warnings: payload.warnings || [],
  };
}

export async function fetchAddressAnalysis(address, fetchImpl = fetch, options = {}) {
  const response = await fetchImpl(ANALYSIS_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      address,
      period: '10',
      period_unit: 'year',
      force_refresh: options.forceRefresh === true,
      neighborhood_radius_miles: options.radiusMiles ?? 1,
      neighborhood_max_age_days: options.maxAgeDays ?? 180,
    }),
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error('The housing service returned an unreadable response.');
  }
  if (!response.ok) throw new Error(payload?.error || 'Address analysis could not be loaded.');
  const isRecord = value => value != null && typeof value === 'object' && !Array.isArray(value);
  const arrays = [payload?.comparables, payload?.neighborhood?.listings, payload?.market?.sfr_series, payload?.market?.bedroom_series];
  if (!isRecord(payload?.subject) || !isRecord(payload?.market) ||
      typeof payload.subject.formatted_address !== 'string' || !payload.subject.formatted_address.trim() ||
      !Array.isArray(payload.market.sfr_series) || !payload.market.sfr_series.length ||
      (payload.warnings != null && (!Array.isArray(payload.warnings) || payload.warnings.some(w => typeof w !== 'string'))) ||
      arrays.some(rows => rows != null && (!Array.isArray(rows) || !rows.every(isRecord)))) {
    throw new Error('The housing service returned an incomplete analysis.');
  }
  const dashboard = dashboardDataFromApi(payload, address);
  if (!dashboard.market.history.some(row => row.city != null)) {
    throw new Error('The housing service returned an incomplete market history.');
  }
  return dashboard;
}
