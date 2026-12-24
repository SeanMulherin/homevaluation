import { useState } from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { predictHome, REGRESSION_PRICE_LIMIT } from './regression';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const fields = [
  { key: 'beds', label: 'Bedrooms', min: 0, max: 20, step: 1, suffix: 'beds' },
  { key: 'baths', label: 'Bathrooms', min: 0, max: 50, step: 0.5, suffix: 'baths' },
  { key: 'sqft', label: 'Living area', min: 500, max: 100000, step: 1, suffix: 'sqft' },
  { key: 'acres', label: 'Lot size', min: 0.01, max: 100, step: 'any', suffix: 'acres' },
  { key: 'yearBuilt', label: 'Year built', min: 1700, max: new Date().getFullYear(), step: 1, suffix: 'year' },
];

function validationError({ min, max, step }, value) {
  if (value === '' || !Number.isFinite(Number(value)) || value < min || value > max) {
    return `Enter a number from ${min} to ${max}.`;
  }
  if (step !== 'any' && !Number.isInteger(Number(value) / step)) {
    return step === 1 ? 'Enter a whole number.' : 'Use whole or half baths.';
  }
  return null;
}

export default function PropertyScenario({ subject, model, children }) {
  const [edits, setEdits] = useState({});
  const original = subject.regressionFacts;
  const baseline = predictHome(model, original);
  const draft = { ...original };
  const errors = {};
  const enabled = new Set(model.ok ? model.factors.map(f => f.key) : []);
  for (const field of fields) {
    const { key } = field;
    if (enabled.has(key) && key in edits) {
      const error = validationError(field, edits[key]);
      if (error) errors[key] = error;
      else draft[key] = Number(edits[key]);
    }
  }

  const invalid = Object.keys(errors).length > 0;
  const scenario = invalid ? null : predictHome(model, draft);
  const outside = [...new Set([...baseline.outside, ...(scenario?.outside ?? [])])];
  const limit = REGRESSION_PRICE_LIMIT;
  const reason = invalid ? 'Check the highlighted inputs.'
    : !model.ok || !fields.some(f => enabled.has(f.key)) ? 'Select factors with enough nearby listings to try a scenario.'
    : !baseline.value || baseline.value <= 0 || !scenario?.value || scenario.value <= 0
      ? 'The model needs a positive estimate for both homes.'
    : baseline.value > limit || scenario.value > limit || (subject.listingPrice ?? subject.estimate) > limit
      ? 'This comparison exceeds the $2 million listing model limit.'
    : null;
  const change = reason ? null : Math.round(scenario.value - baseline.value);

  return <aside className="scenario-panel" aria-label="Property scenario controls">
    <div className="panel-heading">
      <h2>What if?</h2>
      <button type="button" className="icon-button" onClick={() => setEdits({})} disabled={!Object.keys(edits).length}
        aria-label="Reset property scenario" title="Reset property scenario"><RotateCcw size={15} /></button>
    </div>
    <div className="control-grid">
      {fields.map(({ key, label, min, max, step, suffix }) => {
        const reported = original[key];
        const disabled = !enabled.has(key) || reported == null;
        const displayed = key === 'acres' && reported != null ? Number(reported.toFixed(4)) : reported;
        return <label key={key} className="field-control">
          <span>{label}</span>
          <div className="field-control__input">
            <input type="number" value={edits[key] ?? displayed ?? ''} disabled={disabled}
              placeholder={reported == null ? 'Unknown' : undefined} min={min} max={max} step={step}
              aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `error-${key}` : undefined}
              onChange={event => setEdits({ ...edits, [key]: event.target.value })} />
            <small>{suffix}</small>
          </div>
          {errors[key] && <span id={`error-${key}`} className="input-error">{errors[key]}</span>}
        </label>;
      })}
    </div>
    <div className="scenario-impact" aria-live="polite">
      <div><SlidersHorizontal size={16} /><span>Scenario listing price</span></div>
      <strong>{reason ? 'Unavailable' : usd.format(scenario.value)}</strong>
      {reason ? <small>{reason}</small> : <>
        <small>{change > 0 ? '+' : ''}{usd.format(change)} relative to the original OLS estimate of {usd.format(baseline.value)}.</small>
        {outside.length > 0 && <small className="input-error">Extrapolation beyond the sample for {outside.join(', ').toLowerCase()}.</small>}
      </>}
      <small>Only factors in the fitted model are editable. Changes here leave the reported facts and all other comparisons intact.</small>
    </div>
    {children}
  </aside>;
}
