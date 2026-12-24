import { useMemo, useState } from 'react';
import { CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';
import { sourceDate } from './DataFreshness';
import RegressionPricing from './RegressionPricing';
import { FACTORS, REGRESSION_PRICE_LIMIT, defaultModelFactors, factorAvailability, factorPlot, factorValue, fitNeighborhoodModel, isRegressionPriceEligible, neighborhoodHomes, predictHome } from './regression';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 });
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const showMoney = (value) => Number.isFinite(value) ? usd.format(value) : 'Unavailable';
const showR2 = (value) => Number.isFinite(value) ? value.toFixed(2) : 'Unavailable';
const palette = { active: '#365b50', inactive: '#73837b', unknown: '#a6ada9', subject: '#b7433f', line: '#414b45' };
const statusGroup = (home) => ['active', 'inactive'].includes(String(home.status).trim().toLowerCase()) ? String(home.status).trim().toLowerCase() : 'unknown';
const formatX = (factor, x) => factor.key === 'active' ? (x === 1 ? 'Active' : 'Inactive') : factor.key === 'yearBuilt' ? Math.round(x).toString() : decimal.format(x);

function FactorTooltip({ active, payload, factor, priceLabel }) {
  const point = active && payload?.[0]?.payload;
  if (!point) return null;
  return <div className="chart-tooltip regression-tooltip">
    <strong>{point.fullAddress || point.address}</strong>
    <span>{point.isSubject ? priceLabel : point.isFitted ? 'OLS listing price estimate' : 'Listed price'}: {showMoney(point.y)}</span>
    <span>{factor.label}: {formatX(factor, point.x)}</span>
    <span>{point.status || 'Unknown status'}{point.propertyType ? ` · ${point.propertyType}` : ''}</span>
    {!point.isSubject && !point.isFitted && <span>Last seen active: {sourceDate(point.lastSeenDate)}</span>}
  </div>;
}

function FactorChart({ factor, plot, yDomain, priceLabel, showLine, showGap }) {
  const chartId = `factor-${factor.key}`;
  return <figure className="factor-figure" aria-labelledby={chartId}>
    <figcaption><h3 id={chartId}>Price vs. {factor.label.toLowerCase()}</h3>
      <p>{plot.points.length} eligible nearby homes{plot.missingCount > 0 ? ` · ${plot.missingCount} missing this factor` : ''}</p>
    </figcaption>
    {plot.points.length || plot.subjectPoint ? <div className="factor-chart">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <ScatterChart margin={{ top: 14, right: 22, bottom: 25, left: 4 }} accessibilityLayer>
          <CartesianGrid stroke="#e4e9e5" strokeDasharray="3 4" />
          <XAxis type="number" dataKey="x" name={factor.label} domain={factor.key === 'active' ? [-0.4, 1.4] : ['auto', 'auto']}
            ticks={factor.key === 'active' ? [0, 1] : undefined} allowDecimals={!['beds', 'yearBuilt', 'active'].includes(factor.key)}
            tickFormatter={(x) => formatX(factor, x)} tick={{ fontSize: 12, fill: '#66706a' }} tickLine={false}
            label={{ value: factor.axis, position: 'insideBottom', offset: -16, fontSize: 12, fill: '#46524b' }} />
          <YAxis type="number" dataKey="y" name="Price (USD)" domain={yDomain} allowDataOverflow width={76} tickFormatter={compact.format} tick={{ fontSize: 12, fill: '#66706a' }} tickLine={false} />
          <ZAxis range={[65, 65]} />
          <Tooltip content={<FactorTooltip factor={factor} priceLabel={priceLabel} />} cursor={{ strokeDasharray: '3 3' }} />
          {showLine && plot.line.length === 2 && <ReferenceLine segment={plot.line} stroke={palette.line} strokeDasharray="5 5" ifOverflow="hidden" />}
          {showLine && showGap && plot.residual.length === 2 && <ReferenceLine segment={plot.residual} stroke={palette.subject} strokeWidth={2} ifOverflow="hidden" />}
          <Scatter name="Active listings" data={plot.points.filter((home) => statusGroup(home) === 'active')} fill={palette.active} fillOpacity={0.65} isAnimationActive={false} />
          <Scatter name="Inactive listings" data={plot.points.filter((home) => statusGroup(home) === 'inactive')} fill="white" stroke={palette.inactive} strokeWidth={1.8} isAnimationActive={false} />
          <Scatter name="Unknown status" data={plot.points.filter((home) => statusGroup(home) === 'unknown')} fill={palette.unknown} shape="triangle" isAnimationActive={false} />
          {showLine && plot.fittedPoint && <Scatter name="OLS estimate" data={[plot.fittedPoint]} fill="white" stroke={palette.line} strokeWidth={2} shape="diamond" isAnimationActive={false} />}
          {plot.subjectPoint && <Scatter name="Subject home" data={[plot.subjectPoint]} fill={palette.subject} stroke="white" strokeWidth={1.5} shape="diamond" isAnimationActive={false} />}
        </ScatterChart>
      </ResponsiveContainer>
    </div> : <div className="factor-empty">No reported {factor.label.toLowerCase()} values in this comparison.</div>}
    <p className="factor-note">{plot.subjectPoint ? `◆ Subject: ${formatX(factor, plot.subjectX)} · ${showMoney(plot.subjectPoint.y)}` : plot.subjectX == null ? `Subject ${factor.label.toLowerCase()} is not reported; no subject marker.` : 'Enter a positive subject price to show its marker.'}</p>
  </figure>;
}

export default function NeighborhoodRegression({ subject, comparables, source, fit, onSelectedChange }) {
  const neighborhood = useMemo(() => fit?.neighborhood ?? neighborhoodHomes(comparables, subject), [fit, comparables, subject]);
  const profile = { ...subject.regressionFacts, address: subject.address, propertyType: subject.propertyType };
  const [localSelection, setLocalSelection] = useState(() => fit?.selected ?? defaultModelFactors(neighborhood.rows, profile));
  const selected = fit?.selected ?? localSelection;
  const setSelected = onSelectedChange ?? setLocalSelection;
  const [priceOverride, setPriceOverride] = useState('');
  const [showLine, setShowLine] = useState(true);
  const hasListingPrice = Number.isFinite(subject.listingPrice) && subject.listingPrice > 0;
  const baselinePrice = hasListingPrice ? subject.listingPrice : subject.valuationSource === 'RentCast AVM' ? subject.estimate : null;
  const subjectPrice = priceOverride.trim() ? Number(priceOverride) : baselinePrice;
  const priceLabel = priceOverride.trim() ? 'Entered subject price' : hasListingPrice ? 'Subject asking price' : 'Subject AVM estimate';
  const rows = neighborhood.rows;
  const eligibleRows = useMemo(() => rows.filter((home) => isRegressionPriceEligible(home.price)), [rows]);
  const availability = useMemo(() => factorAvailability(eligibleRows), [eligibleRows]);
  const model = useMemo(() => fit?.model ?? fitNeighborhoodModel(rows, selected), [fit, rows, selected]);
  const prediction = predictHome(model, profile);
  const showGap = !prediction.outside.length && isRegressionPriceEligible(subjectPrice) && isRegressionPriceEligible(prediction.value);
  const plottedFactors = FACTORS.filter(({ key }) => key !== 'distance' || selected.includes(key));
  const plots = plottedFactors.map((factor) => factorPlot(rows, profile, subjectPrice, factor, model));
  const prices = [
    ...eligibleRows.map((home) => home.price),
    ...(Number.isFinite(subjectPrice) && subjectPrice > 0 ? [subjectPrice] : []),
    ...(showLine ? plots.flatMap((plot) => plot.line.map((point) => point.y)) : []),
  ];
  const lo = prices.length ? Math.min(...prices) : 0;
  const hi = prices.length ? Math.max(...prices) : 1;
  const padding = Math.max((hi - lo) * 0.1, hi * 0.03, 1);
  // The eligibility cutoff applies to the training set, not the plot window.
  const yDomain = [lo < 0 ? lo - padding : Math.max(0, lo - padding), hi + padding];
  const trainingSet = new Set(model.rows);
  const otherTypes = rows.filter((home) => home.propertyType !== subject.propertyType).length;
  const omitted = model.omitted.map(({ label, reason }) => `${label}: ${reason.toLowerCase()}`);

  const modelPredictors = model.ok ? model.factors.map(factor =>
    factor.key === 'active' ? '1 if active, 0 if inactive' : factor.axis
  ) : [];

  return <section className="analysis-section regression-section" id="regression" aria-label="Neighborhood price regression">
    <div className="section-heading"><div><h2>Neighborhood Pricing Model</h2>
      <p>For nearby home <i>i</i>, I model listing price as a linear function of its observed characteristics. I fit the model using ordinary least squares (OLS) on complete observations, excluding the subject home. Each slope describes the association with asking price, holding the other included predictors fixed.</p>
    </div></div>
    {model.ok && <div className="regression-model-intro">
      <div className="regression-equation" role="region" aria-label="Regression model equation" tabIndex={0}>
        <math display="block" aria-label={`y sub i equals beta zero ${modelPredictors.map((_, j) => `plus beta ${j + 1} times X sub i ${j + 1}`).join(' ')} plus epsilon sub i`}>
          <mrow>
            <msub><mi>y</mi><mi>i</mi></msub><mo>=</mo><msub><mi>β</mi><mn>0</mn></msub>
            {modelPredictors.map((_, j) => <mrow key={j}><mo>+</mo><msub><mi>β</mi><mn>{j + 1}</mn></msub><msub><mi>X</mi><mrow><mi>i</mi><mn>{j + 1}</mn></mrow></msub></mrow>)}
            <mo>+</mo><msub><mi>ε</mi><mi>i</mi></msub>
          </mrow>
        </math>
      </div>
      <p>Here, <i>y</i><sub>i</sub> is the listing price in USD, <i>β</i><sub>0</sub> is the intercept, and <i>ε</i><sub>i</sub> represents unexplained variation.</p>
      <dl className="regression-predictor-definitions">{modelPredictors.map((definition, j) => <div key={j}><dt><i>X</i><sub>i{j + 1}</sub></dt><dd>{definition}</dd></div>)}</dl>
      <p className="regression-model-scope">The equation shows the factors used in this fit. I limit the sample to listings at or below {showMoney(REGRESSION_PRICE_LIMIT)}. Excluding higher asking prices can pull estimates down near the cutoff.</p>
    </div>}
    <fieldset className="regression-factors"><legend>Factors in the regression</legend>
      {availability.map((factor) => {
        const subjectMissing = factorValue(profile, factor.key) == null;
        const reason = factor.reason || (subjectMissing ? 'Not reported for subject home' : null);
        return <label key={factor.key} className={reason ? 'factor-unavailable' : ''}>
          <input type="checkbox" checked={selected.includes(factor.key)} disabled={Boolean(reason) && !selected.includes(factor.key)} onChange={(event) => setSelected(event.target.checked ? [...selected, factor.key] : selected.filter((key) => key !== factor.key))} />
          <span>{factor.label}<small>{reason || `${factor.count}/${eligibleRows.length} eligible homes reported`}</small></span>
        </label>;
      })}
    </fieldset>
    {source?.status !== 'ok' && source?.status !== 'idle' && <p className="regression-note" role="status">{source?.error || 'Neighborhood listings are not available in this response. Refresh to retrieve them from the updated data service.'} The AVM’s selected comparables are not substituted for a neighborhood search.</p>}
    {source?.has_more && <p className="regression-note">The search reached its retrieval limit. This is a partial neighborhood sample; reduce the radius to narrow the search.</p>}
    {otherTypes > 0 && <p className="regression-note">{otherTypes} homes have a different or unknown property type from the subject ({subject.propertyType}).</p>}
    {model.excludedPriceCount > 0 && <p className="regression-note">{model.excludedPriceCount} of {rows.length} neighborhood listings {model.excludedPriceCount === 1 ? 'is' : 'are'} excluded from this OLS model and its figures because the asking price exceeds {showMoney(REGRESSION_PRICE_LIMIT)}. Reported prices remain unchanged in the property table.</p>}
    <div className="regression-stats" aria-label="Regression results" aria-live="polite">
      <div><span>{model.ok ? 'Homes used in model' : 'Complete homes for model'}</span><strong>{model.n} / {model.eligibleCount} eligible</strong><small>{model.excludedPriceCount} above {compact.format(REGRESSION_PRICE_LIMIT)} excluded · {model.missingCount} missing selected factors</small></div>
      <div><span>Estimated listing price</span><strong>{showMoney(prediction.value > 0 ? prediction.value : null)}</strong><small>{prediction.outside.length ? 'Extrapolated from nearby listings' : 'Fitted from nearby asking prices'}</small></div>
      <div><span>Adjusted R²</span><strong>{model.ok ? showR2(model.adjustedRSquared) : 'Unavailable'}</strong><small>Fit adjusted for number of factors</small></div>
      <div><span>Leave-one-out RMSE</span><strong>{model.ok ? showMoney(model.looRmse) : 'Unavailable'}</strong><small>Prediction error when holding out each home</small></div>
    </div>
    {!model.ok && source?.status !== 'idle' && <p className="regression-note" role="status">{model.reason}</p>}
    {omitted.length > 0 && <p className="regression-note">Omitted from this fit: {omitted.join('; ')}.</p>}
    {prediction.missing.length > 0 && <p className="regression-note">Subject prediction unavailable: missing {prediction.missing.join(', ').toLowerCase()}. Display defaults are not used as observed facts.</p>}
    {prediction.outside.length > 0 && <p className="regression-note">Subject outside the fitted neighborhood range for {prediction.outside.join(', ').toLowerCase()}. Any prediction extrapolates beyond these homes.</p>}
    {model.ok && model.n < 30 && <p className="regression-context">Small sample ({model.n} homes, {model.factors.length} factors). Coefficients can be sensitive to individual listings.</p>}
    <RegressionPricing model={model} prediction={prediction} comparisonPrice={baselinePrice} comparisonLabel={priceLabel}
      priceOverride={priceOverride} onPriceChange={setPriceOverride} idle={source?.status === 'idle'} />
    <div className="regression-plot-controls">
      <p>{priceLabel}: <strong>{Number.isFinite(subjectPrice) && subjectPrice > 0 ? showMoney(subjectPrice) : 'Unavailable'}</strong>. The markers use the home’s reported characteristics. Scenario edits stay separate.</p>
      <label className="regression-check"><input type="checkbox" checked={showLine} onChange={(event) => setShowLine(event.target.checked)} />Show adjusted model lines</label>
    </div>
    <div className="regression-legend" aria-label="Figure legend"><span><i className="legend-active" />Active</span><span><i className="legend-inactive" />Inactive</span><span><i className="legend-unknown" />Unknown status</span><span><i className="legend-subject" />Subject price</span>{showLine && <><span><i className="legend-fit" />OLS estimate</span><span><i className="legend-line" />Subject-specific OLS line</span></>}</div>
    <p className="regression-context">Every figure shares the same price axis. Nearby listings are limited to {showMoney(REGRESSION_PRICE_LIMIT)}, while the subject marker keeps its full comparison price. Each dashed line holds the other fitted factors at the subject home's values. {showGap && showLine && 'Vertical red segments show the gap from the fitted listing price. '}Overlapping points may represent multiple homes.</p>
    <div className="factor-scroll" role="region" aria-label="Property factor figures, scroll horizontally" tabIndex={0}>{plottedFactors.map((factor, i) => <FactorChart key={factor.key} factor={factor} plot={plots[i]} yDomain={yDomain} priceLabel={priceLabel} showLine={showLine} showGap={showGap} />)}</div>
    {model.ok && <details className="regression-details"><summary>Model coefficients and fit details</summary>
      <p>Ordinary least squares with an intercept, using complete observations priced at or below {showMoney(REGRESSION_PRICE_LIMIT)} and excluding the subject. Effects below hold other factors fixed; they describe associations, not causal effects.</p>
      <div className="table-wrap"><table><thead><tr><th>Factor</th><th>Change in fitted price</th><th>Unit</th></tr></thead><tbody>{model.coefficients.map((factor) => <tr key={factor.key}><td>{factor.label}</td><td>{showMoney(factor.value * factor.increment)}</td><td>{factor.unit}</td></tr>)}</tbody></table></div>
      <p>Intercept: {showMoney(model.intercept)} · R²: {showR2(model.rSquared)} · In-sample RMSE: {showMoney(model.rmse)} · Residual degrees of freedom: {model.degreesOfFreedom}. Leave-one-out error holds the selected factor set fixed.</p>
    </details>}
    <details className="regression-details"><summary>View homes behind the figures</summary>
      <p>The plots and regression use homes priced at or below {showMoney(REGRESSION_PRICE_LIMIT)}; the regression additionally requires every included factor. Reported prices remain unchanged below. {neighborhood.excluded.subject} subject records and {neighborhood.excluded.duplicates} repeated property records excluded; {neighborhood.excluded.price} records without a valid price excluded.</p>
      <div className="table-wrap"><table><thead><tr><th>Property</th><th>Listed price</th><th>Status</th><th>Sqft</th><th>Beds</th><th>Baths</th><th>Acres</th><th>Year built</th><th>Last seen active</th><th>Model</th></tr></thead><tbody>{rows.map((home, i) => <tr key={home.id || `${home.fullAddress}-${i}`}><td>{home.fullAddress || home.address}</td><td>{showMoney(home.price)}</td><td>{home.status}</td>{['sqft', 'beds', 'baths', 'acres', 'yearBuilt'].map((key) => <td key={key}>{home[key] == null ? 'Unknown' : key === 'yearBuilt' ? home[key] : decimal.format(home[key])}</td>)}<td>{sourceDate(home.lastSeenDate)}</td><td>{home.price > REGRESSION_PRICE_LIMIT ? `Above ${compact.format(REGRESSION_PRICE_LIMIT)} limit` : model.ok ? trainingSet.has(home) ? 'Included' : 'Missing factors' : 'Not fitted'}</td></tr>)}</tbody></table></div>
    </details>
  </section>;
}
