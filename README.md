# Home and Neighborhood Valuation Model

An interactive housing analysis application that combines a RentCast valuation and nearby listings with Zillow market history. The interface fits a selectable ordinary least squares price model, compares the subject property with nearby homes, and displays factor-specific figures.

## Public website

The frontend is published with GitHub Pages at:

https://seanmulherin.github.io/homevaluation/

GitHub Actions builds the React application from this repository. The browser sends analysis requests directly to the separately hosted housing API at `https://web-app-housing.onrender.com/api/analysis`; no ChatGPT Sites runtime or proxy is used.

## Local development

The existing Vinext development server remains available:

```bash
npm install
npm run dev
```

To build the same static files deployed to GitHub Pages:

```bash
npm run build:github
```

## Validation

```bash
npm test
npm run build:github
```

## Neighborhood regression

The model fits asking prices using unweighted ordinary least squares with an intercept. The neighborhood sample is separate from the RentCast AVM comparables. It includes active and last known inactive asking prices through $2,000,000. An inactive listing does not establish a sale. Removing listings above the cap can bias the fit near the upper end.

Eligible factors include square footage, bedrooms, bathrooms, acreage, year built, listing status and distance. The fit requires at least eight complete homes and three residual degrees of freedom. The subject is excluded. Factor charts show eligible observations and conditional lines holding other included factors at the subject’s reported values. The scenario panel applies the same fitted coefficients to a hypothetical profile. Changing factors resets the scenario. Reported facts, RentCast estimates and the original asking price comparison stay fixed.

Leave-one-out RMSE summarizes prediction errors with the selected factors held fixed. A 95% prediction interval for a single listing uses the residual standard error, subject leverage and a Student t critical value. It assumes independent, normally distributed errors with constant variance and a correctly specified linear mean. Truncation, spatial dependence and incomplete samples can affect coverage. The interval does not cover sale prices or certify fair value.

## Market context and comparable listings

The five-year change compares the same calendar month in the city single-family ZHVI five years apart. The hypothetical path scales one Zillow series to the RentCast estimate at the latest month. Missing values in the selected index remain gaps.

The listing comparison uses at least three distinct comparable properties, preferring active listings when there are at least three. With sufficient size data, it scales prices per square foot to the subject’s reported living area. Weights use a similarity floor of 0.05 and inverse distance in miles with a 0.25-mile offset. If a component is missing for any comparable, that component is omitted for the whole group. The quality label describes the available sample. It is a heuristic without a statistical confidence level.

The tests use local synthetic data and mocked services. They require no RentCast credits.
