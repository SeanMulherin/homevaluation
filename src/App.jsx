'use client';

import { useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bath,
  BedDouble,
  Building2,
  CalendarDays,
  CircleDollarSign,
  Info,
  LandPlot,
  MapPin,
  RefreshCw,
  Ruler,
  Search,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  Brush,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  comparableDealAssessment,
  indexedHistory,
  marketChange,
  summarizeComparables,
} from './analytics';
import {
  dashboardDataFromApi,
  fetchAddressAnalysis,
} from './api';
import PropertyScenario from './PropertyScenario';
import { defaultModelFactors, fitNeighborhoodModel, neighborhoodHomes } from './regression';
import NeighborhoodRegression from './NeighborhoodRegression';
import DataFreshness, { NeighborhoodScopeControls } from './DataFreshness';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const compactMoney = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 });
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const moneyOrUnavailable = (value, compact = false) => (
  Number.isFinite(value) && value > 0 ? (compact ? compactMoney : money).format(value) : 'Not available'
);
const initialDashboard = dashboardDataFromApi({}, '');
const signedPercent = value => Number.isFinite(value)
  ? `${value > 0 ? '+' : ''}${value.toFixed(1)}%` : 'Unavailable';
function weighting(summary) {
  const factors = [summary.usesFit && 'similarity', summary.usesDistance && 'distance'].filter(Boolean);
  return factors.length ? `Weighted by ${factors.join(' and ')}` : 'Equal weights';
}

function Metric({ label, value, detail, tone = 'default', icon: Icon }) {
  return (
    <div className={`metric metric--${tone}`}>
      <div className="metric__label"><Icon size={15} aria-hidden="true" />{label}</div>
      <div className="metric__value">{value}</div>
      <div className="metric__detail">{detail}</div>
    </div>
  );
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <strong>{label}</strong>
      {payload.filter((item) => item.value != null).map((item) => (
        <span key={item.dataKey} style={{ color: item.color }}>{item.name}: {money.format(item.value)}</span>
      ))}
    </div>
  );
}

function App() {
  const requestSequence = useRef(0);
  const requestInFlight = useRef(false);
  const [hasResults, setHasResults] = useState(false);
  const [query, setQuery] = useState('');
  const [dashboard, setDashboard] = useState(initialDashboard);
  const [isLoading, setIsLoading] = useState(false);
  const [neighborhoodRadius, setNeighborhoodRadius] = useState(1);
  const [neighborhoodAge, setNeighborhoodAge] = useState(180);
  const [loadError, setLoadError] = useState('');
  const [selection, setSelection] = useState(null);
  const [appliedScope, setAppliedScope] = useState(null);
  const [historyRange, setHistoryRange] = useState(10);
  const [showSubjectIndex, setShowSubjectIndex] = useState(true);
  const currentSubject = dashboard.subject;
  const currentMarket = dashboard.market;
  const { estimate, marketBenchmark, marketFallback, low, high, listingPrice, squareFeet } = currentSubject;
  const hasRange = estimate > 0 && low > 0 && high >= low;
  const neighborhood = useMemo(() => neighborhoodHomes(
    dashboard.neighborhood?.status === 'ok' ? dashboard.neighborhood.listings : [], currentSubject,
  ), [dashboard.neighborhood, currentSubject]);
  const fit = useMemo(() => {
    const selected = selection ?? defaultModelFactors(neighborhood.rows, currentSubject.regressionFacts);
    return { neighborhood, selected, model: fitNeighborhoodModel(neighborhood.rows, selected) };
  }, [neighborhood, selection, currentSubject]);
  const compSummary = useMemo(
    () => summarizeComparables(dashboard.comparables, estimate, squareFeet),
    [dashboard.comparables, estimate, squareFeet],
  );
  const active = dashboard.comparables.filter(comp => comp.status.toLowerCase() === 'active');
  const activeOnly = active.length >= 3;
  const deal = comparableDealAssessment(activeOnly ? active : dashboard.comparables, listingPrice, squareFeet);
  const { rows: history, basis } = useMemo(
    () => indexedHistory(currentMarket.history, historyRange, estimate),
    [currentMarket.history, historyRange, estimate],
  );
  const premium = estimate > 0 && marketBenchmark > 0 ? (estimate / marketBenchmark - 1) * 100 : null;
  const fiveYearChange = marketChange(currentMarket.history, 5);
  const pendingScope = appliedScope && (appliedScope.radius !== neighborhoodRadius || appliedScope.age !== neighborhoodAge);

  const analyzeAddress = async (address) => {
    const normalized = address.trim();
    if (!normalized || requestInFlight.current) return;
    requestInFlight.current = true;
    const requestId = ++requestSequence.current;
    setIsLoading(true);
    setHasResults(false);
    setLoadError('');
    try {
      const nextDashboard = await fetchAddressAnalysis(normalized, fetch, { radiusMiles: neighborhoodRadius, maxAgeDays: neighborhoodAge });
      if (requestId !== requestSequence.current) return;
      setDashboard(nextDashboard);
      setSelection(null);
      setAppliedScope({ radius: neighborhoodRadius, age: neighborhoodAge });
      setHasResults(true);
    } catch (error) {
      if (requestId === requestSequence.current) {
        setLoadError(error.message || 'Address analysis could not be loaded.');
      }
    } finally {
      if (requestId === requestSequence.current) { setIsLoading(false); requestInFlight.current = false; }
    }
  };

  const runAnalysis = (event) => {
    event.preventDefault();
    void analyzeAddress(query);
  };

  const lookupFailed = ['error', 'unavailable'].includes(currentSubject.listingLookupStatus);
  const listingDetail = listingPrice
    ? [currentSubject.listedDate !== 'Not available' ? `Listed ${currentSubject.listedDate}` : null,
      currentSubject.daysOnMarket ? `${currentSubject.daysOnMarket} days on market` : null].filter(Boolean).join(' | ') || 'Active RentCast sale listing'
    : lookupFailed ? 'Listing lookup unavailable' : 'No active sale listing found';
  const dealLabel = !listingPrice ? listingDetail : !deal.expectedValue ? 'At least three comparable listings required'
    : deal.dollarGap > 0 ? 'Below the comparison price' : deal.dollarGap < 0 ? 'Above the comparison price' : 'At the comparison price';
  const dealTone = deal.discountPercent == null ? 'neutral'
    : deal.discountPercent > 0 ? 'positive' : deal.discountPercent < 0 ? 'negative' : 'neutral';
  const lastSale = currentSubject.lastSaleDate?.slice(0, 10);
  const lastSaleDate = /^\d{4}-\d{2}-\d{2}$/.test(lastSale) && Number.isFinite(Date.parse(lastSale))
    ? new Date(lastSale).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : currentSubject.lastSaleDate;

  return (
    <main className="app-shell">
      <header className="portfolio-header">
        <div className="portfolio-nav-container">
          <a className="portfolio-logo" href="https://seanmulherin.github.io/" aria-label="Sean Mulherin home">SM</a>
          <nav aria-label="Main navigation"><ul className="portfolio-nav-list">
            <li><a href="https://seanmulherin.github.io/apps.html">Apps</a></li>
            <li><a href="https://seanmulherin.github.io/papers.html">Scholarship</a></li>
            <li><a href="https://seanmulherin.github.io/lectures.html">Teachings</a></li>
            <li><a href="https://seanmulherin.github.io/resume.html">CV</a></li>
          </ul></nav>
        </div>
      </header>

      <section className="workspace-header" id="overview">
        <div className="workspace-header__copy">
          <h1>Home and neighborhood valuation model</h1>
          {hasResults && <p className="result-address" role="status">Showing results for <strong>{currentSubject.address}</strong></p>}
        </div>
        <div className="address-entry">
        <form className="address-search" onSubmit={runAnalysis}>
          <MapPin size={18} aria-hidden="true" />
          <input value={query} disabled={isLoading} maxLength={500} onChange={(event) => { setQuery(event.target.value); setLoadError(''); }} required aria-describedby={isLoading ? "analysis-progress" : undefined} aria-label="Property address" placeholder="Insert the full address [Street address, City, ST ZIP]" />
          <button type="submit" disabled={isLoading || !query.trim()}>{isLoading ? <RefreshCw className="is-spinning" size={17} /> : <Search size={17} />}{isLoading ? 'Analyzing' : 'Analyze'}</button>
        </form>
        {isLoading && <p id="analysis-progress" className="analysis-progress" role="status"><Info size={18} aria-hidden="true" /><span>Your analysis is running. This may take 1–2 minutes.</span></p>}
        {!hasResults && loadError && <p className="analysis-request-error" role="alert">{loadError} Please try again.</p>}
        </div>
      </section>


      {hasResults && !isLoading && <div className="dashboard-grid" data-state="ready">
        <PropertyScenario key={fit.selected.join(',')} subject={currentSubject} model={fit.model}>
          <NeighborhoodScopeControls
            loading={isLoading} radius={neighborhoodRadius} maxAge={neighborhoodAge}
            onScopeChange={(radius, age) => { setNeighborhoodRadius(radius); setNeighborhoodAge(age); }}
          />
          {pendingScope && <p className="scope-notice" role="status">Showing the previous search ({appliedScope.radius} mi, {appliedScope.age} days). Click Analyze to apply these settings.</p>}
          <div className="source-note"><Info size={15} /><p>{dashboard.warnings[0] || 'The model uses asking prices. A home may sell for more or less.'}</p></div>
        </PropertyScenario>

        <div className="analysis-canvas">
          <section className="metrics-row" aria-label="Valuation summary">
            {marketFallback > 0
              ? <Metric icon={CircleDollarSign} label="Market fallback (no AVM)" value={moneyOrUnavailable(marketFallback)} detail={`Zillow · ${currentMarket.primaryLabel} · ${currentSubject.marketFallbackAsOf}`} tone="primary" />
              : <Metric icon={CircleDollarSign} label="RentCast estimated value" value={moneyOrUnavailable(estimate)} detail={hasRange ? `${moneyOrUnavailable(low)} – ${moneyOrUnavailable(high)} range` : 'Valuation range not reported'} tone="primary" />}
            <Metric icon={Building2} label="City benchmark" value={moneyOrUnavailable(marketBenchmark)} detail={`Zillow single-family index · ${currentSubject.marketAsOf}`} />
            <Metric icon={TrendingUp} label="Market premium" value={signedPercent(premium)} detail={`RentCast estimate vs. ${currentMarket.location} single-family index`} tone={premium > 0 ? 'positive' : 'default'} />
            <Metric icon={BarChart3} label="Comparable asking prices" value={moneyOrUnavailable(compSummary.weightedValue, true)} detail={`${compSummary.count} listings · ${weighting(compSummary)}`} />
            <Metric icon={Activity} label="5-year market change" value={signedPercent(fiveYearChange)} detail={fiveYearChange == null ? 'Both months are required, five years apart' : `${currentMarket.location} single-family index`} tone={fiveYearChange > 0 ? 'positive' : 'default'} />
          </section>

          <NeighborhoodRegression subject={currentSubject} fit={fit} onSelectedChange={setSelection}
            comparables={neighborhood.rows} source={dashboard.neighborhood} />

          <section className="analysis-section" id="market">
            <div className="section-heading">
              <div><span className="eyebrow">Market trajectory</span><h2>Value history and home-type context</h2><p>How have home values in {currentMarket.location} changed over time? I use Zillow’s Home Value Index (ZHVI) to track the typical home in each group.</p></div>
              <div className="chart-actions">
                <div className="segmented" aria-label="History range">
                  {[1, 5, 10, 'all'].map((range) => <button key={range} className={historyRange === range ? 'is-active' : ''} onClick={() => setHistoryRange(range)}>{range === 'all' ? 'All' : `${range}Y`}</button>)}
                </div>
                <label className="toggle"><input type="checkbox" disabled={!basis} checked={Boolean(basis && showSubjectIndex)} onChange={(event) => setShowSubjectIndex(event.target.checked)} /><span />Hypothetical history</label>
              </div>
            </div>
            {history.length ? <div className="chart-frame chart-frame--history">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart key={historyRange} data={history} margin={{ top: 16, right: 24, left: 4, bottom: 8 }}>
                  <CartesianGrid stroke="#dfe4df" strokeDasharray="3 4" vertical={false} />
                  <XAxis dataKey="date" minTickGap={40} tick={{ fill: '#66706a', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis width={72} tickFormatter={(value) => compactMoney.format(value)} tick={{ fill: '#66706a', fontSize: 12 }} axisLine={false} tickLine={false} domain={['auto', 'auto']} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend verticalAlign="top" align="left" iconType="line" wrapperStyle={{ paddingBottom: 18, fontSize: 12 }} />
                  <Line type="monotone" dataKey="city" name="Single-family homes" stroke="#365b50" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
                  {currentMarket.hasBedroomSeries && <Line type="monotone" dataKey="bedroom" name={currentMarket.primaryLabel} stroke="#d18b35" strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />}
                  {basis && showSubjectIndex && <Line type="monotone" dataKey="subjectIndex" name="Hypothetical home value" stroke="#b7433f" strokeWidth={2.5} strokeDasharray="7 5" dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />}
                  <Brush dataKey="date" height={25} stroke="#9aa79f" fill="#f6f8f5" travellerWidth={8} />
                </ComposedChart>
              </ResponsiveContainer>
            </div> : <p>Market history is unavailable for this period.</p>}
            <div className="insight-strip">
              <div><Sparkles size={16} /><span>{basis
                ? `What if this home had moved with the ${basis === 'bedroom' ? currentMarket.primaryLabel.toLowerCase() : 'single-family homes'} index? I work backward from the RentCast estimate. The dashed line is a hypothetical history.`
                : 'A hypothetical history requires a RentCast estimate and a usable market index.'}</span></div>
              {estimate > 0 && <div><CalendarDays size={16} /><span>RentCast estimate requested in <strong>{currentSubject.valuationAsOf}</strong></span></div>}
            </div>
          </section>

          <section className="property-facts">
            <div className="section-heading"><div><span className="eyebrow">Subject property</span><h2>Property facts</h2></div></div>
            <div className="facts-grid">
              <div><BedDouble size={18} /><span>Beds / baths<strong>{currentSubject.beds ?? 'Unknown'} / {(currentSubject.baths == null ? 'Unknown' : currentSubject.baths.toFixed(1))}</strong></span></div>
              <div><Ruler size={18} /><span>Living area<strong>{currentSubject.squareFeet == null ? 'Unknown' : `${number.format(currentSubject.squareFeet)} sqft`}</strong></span></div>
              <div><LandPlot size={18} /><span>Lot size<strong>{(currentSubject.acres == null ? 'Unknown' : currentSubject.acres.toFixed(2))} acres</strong></span></div>
              <div><CalendarDays size={18} /><span>Year built<strong>{currentSubject.yearBuilt ?? 'Unknown'}</strong></span></div>
              <div><CircleDollarSign size={18} /><span>Last sale<strong>{moneyOrUnavailable(currentSubject.lastSalePrice)}</strong></span></div>
              <div><Bath size={18} /><span>Last sale date<strong>{lastSaleDate}</strong></span></div>
            </div>
          </section>

          <section className="deal-assessment" aria-label="Comparable listing comparison">
            <div className="section-heading deal-assessment__heading">
              <div><span className="eyebrow">Listing price comparison</span><h2>How does the asking price compare?</h2>
                <p>Here, I compare the asking price with prices from RentCast’s comparable listings, using the home’s reported characteristics.</p></div>
              <span className={`confidence-pill confidence-pill--${deal.quality.toLowerCase()}`}>Comparable data quality · {deal.quality}</span>
            </div>
            <div className="deal-grid">
              <div className="deal-stat deal-stat--asking"><span>Current asking price</span><strong>{moneyOrUnavailable(listingPrice)}</strong><small>{listingDetail}</small></div>
              <div className="deal-stat"><span>Comparison price</span><strong>{moneyOrUnavailable(deal.expectedValue)}</strong><small>{deal.expectedValue ? deal.adjustedForSize ? 'Adjusted to reported living area' : 'Average asking price' : 'At least three listings required'}</small></div>
              <div className={`deal-stat deal-stat--${dealTone}`}><span>Discount to comparison price</span><strong>{signedPercent(deal.discountPercent)}</strong><small>{dealLabel}</small></div>
              <div className={`deal-stat deal-stat--${dealTone}`}><span>Dollar difference</span><strong>{deal.dollarGap == null ? 'Unavailable' : `${deal.dollarGap > 0 ? '+' : ''}${money.format(deal.dollarGap)}`}</strong><small>Comparison price minus asking price</small></div>
            </div>
            <div className="deal-method"><Info size={15} /><span>{deal.count} {activeOnly ? 'active listings' : 'comparable listings, including any last asking prices for inactive homes'}. {deal.expectedValue ? weighting(deal) + '. ' : ''}A listing price tells us what the seller asked. It doesn’t tell us what the buyer paid.</span></div>
            <div className="deal-method"><Info size={15} /><span>I use the number of homes, similarity scores, price dispersion and availability of distance data to rate the comparison. This is a rule of thumb. It doesn’t measure the probability that the asking price is fair.</span></div>
          </section>

          <DataFreshness dashboard={dashboard} mode="api" loading={isLoading} />
        </div>
      </div>}

      <footer className="footer"><p>Estimates are informational and should not replace an appraisal or professional advice.</p><span>RentCast + Zillow data model</span></footer>
    </main>
  );
}

export default App;
