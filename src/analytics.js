const positive = value => Number.isFinite(value) && value > 0;

const abbreviations = {
  street: 'st', avenue: 'ave', road: 'rd', drive: 'dr', lane: 'ln', court: 'ct',
  boulevard: 'blvd', place: 'pl', north: 'n', south: 's', east: 'e', west: 'w',
};

// Keep unit numbers. A repeated apartment and another apartment in the
// same building must have different treatment in both comparable summaries.
function propertyKeys(home) {
  const keys = [];
  if (home.id) keys.push('id:' + String(home.id).trim().toLowerCase());
  const address = String(home.fullAddress || home.address || '').toLowerCase()
    .replace(/\b(\d{5})-\d{4}\b/g, '$1')
    .replace(/\b(?:apt|apartment|unit|suite)\b\.?\s*#?|#/g, ' unit ')
    .replace(/\b[a-z]+\b/g, word => Object.hasOwn(abbreviations, word) ? abbreviations[word] : word)
    .replace(/[^a-z0-9]/g, '');
  if (address) keys.push('address:' + address);
  return keys;
}

export function uniqueComparables(comparables, subject = {}) {
  // Group IDs and addresses together so an alias in a later record cannot
  // reintroduce the subject or count an earlier listing a second time.
  const groups = [{ keys: new Set(propertyKeys(subject)), subject: true }];
  for (const home of new Set(comparables)) {
    const keys = propertyKeys(home);
    const group = { keys: new Set(keys), home };
    for (let i = groups.length - 1; i >= 0; i--) {
      const prior = groups[i];
      if (!keys.some(key => prior.keys.has(key))) continue;
      groups.splice(i, 1);
      for (const key of prior.keys) group.keys.add(key);
      if (prior.subject) group.subject = true;
      else if ((Date.parse(prior.home.lastSeenDate) || 0) >= (Date.parse(group.home.lastSeenDate) || 0)) {
        group.home = prior.home;
      }
    }
    groups.push(group);
  }
  return groups.filter(g => !g.subject && positive(g.home.price)).map(g => g.home);
}

function weightedSummary(homes, values) {
  // Only use a weight component when every home reports it. In particular,
  // an unknown distance should never be treated as a zero-mile distance.
  const usesDistance = homes.length > 0 && homes.every(h => Number.isFinite(h.distance) && h.distance >= 0);
  const usesFit = homes.length > 0 && homes.every(h => Number.isFinite(h.fit) && h.fit >= 0 && h.fit <= 1);
  let total = 0;
  let sum = 0;
  homes.forEach((home, i) => {
    const weight = (usesFit ? Math.max(0.05, home.fit) : 1) / (usesDistance ? home.distance + 0.25 : 1);
    total += weight;
    sum += values[i] * weight;
  });
  return { usesDistance, usesFit, weightedValue: total ? sum / total : null };
}

export function weightedComparableValue(comparables) {
  const homes = uniqueComparables(comparables);
  return weightedSummary(homes, homes.map(h => h.price)).weightedValue;
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function summarizeComparables(comparables, subjectValue, subjectSqft) {
  const homes = uniqueComparables(comparables);
  const prices = homes.map(h => h.price);
  const medianPrice = median(prices);
  return {
    count: homes.length,
    medianPrice,
    medianPpsf: median(homes.filter(h => positive(h.sqft)).map(h => h.price / h.sqft)),
    ...weightedSummary(homes, prices),
    subjectPpsf: positive(subjectValue) && positive(subjectSqft) ? subjectValue / subjectSqft : null,
    differenceFromMedian: medianPrice && positive(subjectValue) ? ((subjectValue / medianPrice) - 1) * 100 : null,
  };
}

export function comparableDealAssessment(comparables, askingPrice, subjectSqft) {
  const homes = uniqueComparables(comparables);
  const sized = positive(subjectSqft) ? homes.filter(h => positive(h.sqft)) : [];
  const adjustedForSize = sized.length >= 3;
  const evidence = adjustedForSize ? sized : homes;
  const values = evidence.map(h => adjustedForSize ? h.price / h.sqft * subjectSqft : h.price);
  const { usesDistance, usesFit, weightedValue } = weightedSummary(evidence, values);
  const count = evidence.length;
  const expectedValue = count >= 3 ? weightedValue : null;
  const dollarGap = expectedValue && positive(askingPrice) ? expectedValue - askingPrice : null;
  // This is a descriptive screen of the available evidence, not an
  // estimated probability. Missing distances or fit scores limit quality.
  let quality = 'Low';
  if (count >= 4 && usesDistance && usesFit) {
    const mean = values.reduce((sum, v) => sum + v, 0) / count;
    const dispersion = Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / count) / mean;
    const averageFit = evidence.reduce((sum, h) => sum + h.fit, 0) / count;
    if (count >= 8 && averageFit >= 0.75 && dispersion <= 0.2) quality = 'High';
    else if (averageFit >= 0.5 && dispersion <= 0.35) quality = 'Medium';
  }
  return {
    count, expectedValue, dollarGap, adjustedForSize, usesDistance, usesFit, quality,
    discountPercent: dollarGap == null ? null : dollarGap / expectedValue * 100,
  };
}

function monthNumber(iso) {
  const [year, month] = iso.split('-').map(Number);
  return year * 12 + month;
}

export function sliceHistory(history, years) {
  if (years === 'all' || !history.length) return history;
  const first = monthNumber(history.at(-1).iso) - years * 12;
  return history.filter(row => monthNumber(row.iso) >= first);
}

export function marketChange(history, years) {
  const latest = history.findLast(row => positive(row.city));
  if (!latest) return null;
  const target = monthNumber(latest.iso) - years * 12;
  const start = history.find(row => monthNumber(row.iso) === target);
  return positive(start?.city) ? (latest.city / start.city - 1) * 100 : null;
}

export function indexedHistory(history, years, estimate) {
  const latest = history.at(-1);
  const basis = !positive(estimate) ? null
    : positive(latest?.bedroom) ? 'bedroom' : positive(latest?.city) ? 'city' : null;
  const rows = sliceHistory(history, years).map(row => ({
    ...row,
    subjectIndex: basis && positive(row[basis]) ? Math.round(row[basis] / latest[basis] * estimate) : null,
  }));
  return { rows, basis };
}
