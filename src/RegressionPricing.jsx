import { REGRESSION_PRICE_LIMIT, isRegressionPriceEligible } from './regression';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const positive = value => Number.isFinite(value) && value > 0;
const amount = value => Number.isFinite(value) ? money.format(value) : 'Unavailable';
const signedAmount = value => !Number.isFinite(value) ? 'Unavailable'
  : value === 0 ? amount(0) : `${value > 0 ? '+' : '−'}${amount(Math.abs(value))}`;
const signedPercent = value => !Number.isFinite(value) ? 'Unavailable'
  : value === 0 ? '0%' : `${value > 0 ? '+' : '−'}${percent.format(Math.abs(value))}%`;

export function regressionPriceComparison(modelValue, price) {
  if (!isRegressionPriceEligible(modelValue) || !isRegressionPriceEligible(price)) return null;
  const difference = price - modelValue;
  return { difference, percent: difference / modelValue * 100,
    direction: difference < 0 ? 'below' : difference > 0 ? 'above' : 'equal' };
}

export default function RegressionPricing({ model, prediction, comparisonPrice, comparisonLabel = 'House price', priceOverride, onPriceChange, idle = false }) {
  const modelValue = model.ok && positive(prediction.value) ? prediction.value : null;
  const entered = priceOverride.trim() !== '';
  const subjectPrice = entered ? Number(priceOverride) : comparisonPrice;
  const label = entered ? 'Entered price' : comparisonLabel;
  const isAvm = label === 'Subject AVM estimate';
  const outsideScope = modelValue > REGRESSION_PRICE_LIMIT || subjectPrice > REGRESSION_PRICE_LIMIT;
  const extrapolating = prediction.outside.length > 0;
  const comparison = !extrapolating && regressionPriceComparison(modelValue, subjectPrice);
  const interval = modelValue && !outsideScope && !extrapolating && prediction.interval;
  const reason = idle ? 'Enter an address and click Analyze to estimate a listing price.'
    : !model.ok ? model.reason
    : prediction.missing.length ? `The subject is missing ${prediction.missing.join(', ').toLowerCase()}. A listing price cannot be estimated.`
    : !modelValue ? 'The model does not produce a positive listing price for this home. Try different factors or a broader search.'
    : outsideScope ? `The comparison or fitted price exceeds the ${amount(REGRESSION_PRICE_LIMIT)} listing limit. I’ve left out the gap and prediction interval.`
    : extrapolating ? `The model extrapolates beyond the observed range for ${prediction.outside.join(', ').toLowerCase()}. I’ve left out the gap and prediction interval.`
    : !positive(subjectPrice) ? 'Enter a positive asking or purchase price to compare with the fitted listing price.' : null;
  return <section className="regression-pricing" aria-label="Regression pricing assessment">
    <h3>OLS listing price estimate and comparison</h3>
    <p>How much might a seller ask for a home like this one? I use nearby asking prices, including the last asking price for inactive listings. A home can leave the market without selling.</p>
    <div className="regression-pricing-grid" aria-live="polite">
      <div><span>OLS listing price estimate</span><strong>{amount(modelValue)}</strong><small>At the subject home's reported characteristics</small></div>
      <div><span>{label}</span><strong>{positive(subjectPrice) ? amount(subjectPrice) : 'Not provided'}</strong><small>{entered ? 'Your comparison price' : isAvm ? 'RentCast address-level estimate' : 'Reported active listing price'}</small></div>
      <div><span>Dollar gap</span><strong>{comparison ? signedAmount(comparison.difference) : 'Unavailable'}</strong><small>Comparison price − OLS estimate</small></div>
      <div><span>Percentage gap</span><strong>{comparison ? signedPercent(comparison.percent) : 'Unavailable'}</strong><small>Dollar gap ÷ OLS estimate</small></div>
    </div>
    <label className="regression-comparison-input">Asking or purchase price to compare (USD)
      <input type="number" min="1" step="any" value={priceOverride} placeholder={positive(comparisonPrice) ? String(comparisonPrice) : 'Enter a price'} onChange={event => onPriceChange(event.target.value)} disabled={idle} />
    </label>
    {reason && <p className="regression-pricing-status" role="status">{reason}</p>}
    {(comparison || interval) && <div className="regression-pricing-verdict" aria-live="polite">
      {comparison && <strong>{label} {comparison.direction === 'equal' ? 'equals' : `is ${percent.format(Math.abs(comparison.percent))}% ${comparison.direction}`} the OLS listing price estimate.</strong>}
      {isAvm && comparison && <p>This gap compares two models. Neither tells us what a buyer paid.</p>}
      {interval && <p>The model’s 95% prediction interval for one new listing with these characteristics is <b>{amount(interval.low)} to {amount(interval.high)}</b>.</p>}
    </div>}
    {interval && <p className="regression-pricing-footnote">This interval assumes the selected linear model is appropriate and errors are independent, normally distributed and have constant variance. Nearby homes can share influences, and the price cutoff can affect coverage.</p>}
    {model.ok && <p className="regression-pricing-footnote">Leave-one-out RMSE summarizes prediction errors across the {model.n} listings. A gap alone doesn’t establish that the home is overpriced or underpriced.</p>}
  </section>;
}
