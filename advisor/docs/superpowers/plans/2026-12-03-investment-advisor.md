# Personal Investment Advisor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local web app that advises a Slovak EUR-based XTB investor where to put each deposit (long-term core) and alerts them to rule-based short-term opportunities, with charts, history, tax awareness and switchable PC/phone notifications.

**Architecture:** Python FastAPI backend owns data ingestion (free sources → SQLite cache), analytics (indicators, detectors, backtests, deposit splitter, FIFO/tax) and notifications, driven by an APScheduler worker. A React/Vite/TypeScript SPA (built with the `frontend-design` skill) consumes a REST API; in production the backend serves the built SPA on `127.0.0.1:8000`.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy 2, SQLite (WAL), pandas, numpy, yfinance, httpx, APScheduler, win11toast, pytest; React 19, Vite, TypeScript, Tailwind CSS v4, shadcn/ui, TanStack Query, react-router, lightweight-charts, Recharts, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-03-investment-advisor-design.md`

## Global Constraints

- Backend binds **127.0.0.1 only**. No auth in v1 (local).
- Base currency **EUR**; every money value shown to the user is EUR unless labelled.
- Never suggest CFDs, leverage, options, shorting, crypto, or non-UCITS (e.g. US-domiciled) ETFs. Suggestions only from instruments with `xtb_available = true`.
- No XTB connection, no broker credentials anywhere.
- Notifications **never contain amounts or holdings values** — instrument + signal name + score only.
- Every screen that shows advice shows "Not financial advice" and the data timestamp; stale/failed sources are visible, never hidden.
- Tests never hit the network (fake sources / recorded fixtures).
- Python env: `python -m venv backend/.venv` + `pip install -e backend[dev]` (uv not installed on this machine; deviation from spec's "uv" is the builder's call).
- Default parameter values (all editable in Settings) — copy exactly:
  - min order **€25**; hypothetical alert position **€1,000**; deposit alternative cheapness margin **15** points
  - opportunity cap: cautious **10%**, balanced **20%**, growth **30%** (warning only)
  - default allocation: cautious **80/15/5**, balanced **60/25/15**, growth **40/35/25** (world / nasdaq100 / tech)
  - quality-dip drawdown **≥20%** from 52w high; RSI(14) **<30**; valuation-low **≤10th** percentile; breakout volume **≥1.5×** 50-day avg; drift threshold **5** percentage points; tax-free approaching **30** days; alert cooldown **14** days
  - notifications: min score **60**, max **3**/day, quiet hours **22:00–07:30** Europe/Bratislava, weekly digest off, phone/PC on, monthly deposit reminder off
  - tax: income tax **19%** up to threshold **€48,441.43**/yr, **25%** above (labelled "verify for current year"); short-term yearly exemption **€500**; long-term (>1 year) exemption cap **€500,000**/yr; health-insurance levy toggle **off**, rate **15%** when on
- Refresh schedule: daily full update **22:30 Europe/Bratislava** Mon–Fri; intraday watchlist check every **30 min** 15:30–22:00 Mon–Fri.

## Review Focus

1. **Source failure or delisted ticker** — refresh records the failure in `source_status`, keeps old data, detectors skip instruments whose last price is older than 5 trading days, UI shows the age. (Task 3, Task 11 tests)
2. **History too short** (new ETF, < 200 rows) — indicators return `None`, detectors return no signal, cheapness uses available components; nothing crashes. (Task 5, Task 9 tests)
3. **First deposit / empty portfolio, or deposit < min order** — empty portfolio splits by target weights; amounts below €25 merge into the largest line; deposit < €25 returns one line to the largest-gap bucket. (Task 8 tests)
4. **London listings quoted in pence (GBp)** and USD listings — prices normalised to major units before FX; EUR values correct. (Task 4 tests)
5. **Oversell / out-of-order trade entry** — selling more than held is rejected with a 422; lots always computed from trades sorted by date then id. (Task 6 tests)

---

## File Structure

```
.gitignore
start.ps1                         dev/prod launcher
install-autostart.ps1             Task Scheduler entry for the worker
README.md
docs/deploy-cloud.md
backend/
  pyproject.toml
  app/
    config.py                     paths, Settings defaults (constants above)
    db.py                         engine, SessionLocal, init_db()
    models.py                     ORM models
    seed/instruments.json         curated universe
    seed/loader.py                seed_universe(), apply_risk_profile()
    data/sources.py               PriceSource protocol, YahooPriceSource, StooqPriceSource
    data/prices.py                refresh_prices()
    data/fx.py                    EcbFxSource, refresh_fx(), to_eur(), normalise_quote()
    data/fundamentals.py          refresh_fundamentals()
    analytics/indicators.py       pure pandas functions
    analytics/cheapness.py        cheapness_score()
    portfolio/lots.py             FIFO lots, holdings
    portfolio/tax.py              tax estimates
    portfolio/splitter.py         plan_deposit()
    signals/base.py               Detector protocol, SignalResult
    signals/detectors.py          six detectors + REGISTRY
    signals/backtest.py           backtest_detector()
    signals/engine.py             evaluate_all(), monitor_positions()
    notify/channels.py            WindowsToastChannel, NtfyChannel
    notify/policy.py              should_send(), dispatch()
    analyst/base.py               Analyst protocol + NoopAnalyst
    jobs/worker.py                scheduler entrypoint
    api/main.py                   FastAPI app, static SPA mount
    api/routes_*.py               routers per area
  tests/                          mirrors app/
frontend/
  src/lib/api.ts, src/lib/format.ts
  src/components/…                design-system components
  src/pages/Dashboard.tsx, Ideas.tsx, Explore.tsx, Instrument.tsx, Portfolio.tsx, Settings.tsx
```

---

### Task 1: Repository, backend skeleton, health endpoint

**Files:**
- Create: `.gitignore`, `backend/pyproject.toml`, `backend/app/__init__.py`, `backend/app/config.py`, `backend/app/api/main.py`
- Test: `backend/tests/test_health.py`

**Interfaces:**
- Produces: `app.api.main:app` (FastAPI); `app.config.DATA_DIR: Path` (= repo `data/`, git-ignored), `app.config.DEFAULTS: dict[str, object]` holding every default from Global Constraints keyed by snake_case names (e.g. `min_order_eur`, `notify_quiet_start`).

- [ ] **Step 1:** `git init`, `.gitignore` covering `backend/.venv`, `data/`, `node_modules`, `frontend/dist`, `__pycache__`, `.env`.
- [ ] **Step 2:** `pyproject.toml` with runtime deps (fastapi, uvicorn[standard], sqlalchemy>=2, pandas, numpy, yfinance, httpx, apscheduler<4, win11toast, pydantic>=2) and `dev` extra (pytest, respx, freezegun). Create venv, install.
- [ ] **Step 3: Failing test** `test_health_returns_ok`: `TestClient(app).get("/api/health").json() == {"status": "ok"}`.
- [ ] **Step 4:** Run `backend/.venv/Scripts/python -m pytest backend/tests -q` → FAIL.
- [ ] **Step 5:** Implement `app` with `GET /api/health`; `config.py` with `DATA_DIR`, `DEFAULTS`.
- [ ] **Step 6:** Run tests → PASS.
- [ ] **Step 7:** Commit `chore: scaffold backend with health endpoint`.

### Task 2: Database models and seed universe

**Files:**
- Create: `backend/app/db.py`, `backend/app/models.py`, `backend/app/seed/instruments.json`, `backend/app/seed/loader.py`
- Test: `backend/tests/test_models.py`, `backend/tests/test_seed.py`

**Interfaces:**
- Produces:
  - `init_db(url: str | None = None) -> sessionmaker` (default `sqlite:///{DATA_DIR}/advisor.db`, enables WAL + foreign keys)
  - ORM classes: `Instrument(id, symbol, yahoo_symbol, stooq_symbol|None, name, exchange, currency, quote_unit['major'|'minor'], type['stock'|'etf'], domicile, ucits:bool, xtb_available:bool, accumulating:bool|None, ter:float|None, theme, tags:JSON, on_watchlist:bool)`, `PriceDaily(instrument_id, date, open, high, low, close, adj_close, volume)` PK(instrument_id,date), `FxDaily(currency, date, eur_rate)` (units of currency per 1 EUR), `FundamentalSnapshot(instrument_id, as_of, metrics:JSON)`, `Bucket(id, key, name, target_pct, preferred_instrument_id)`, `BucketMember(bucket_id, instrument_id)`, `Trade(id, date, instrument_id, side['buy'|'sell'], qty, price, fees, currency, bucket_tag['core'|'opportunity'], signal_event_id|None, target_price|None, stop_price|None, note)`, `SignalEvent(id, detector, instrument_id, date, score, payload:JSON, status['new'|'seen'|'dismissed'|'acted'], created_at)`, `Setting(key, value:JSON)`, `NotificationLog(id, sent_at, channel, signal_event_id|None, title, ok:bool, error|None)`, `SourceStatus(source, last_success|None, last_failure|None, last_error|None)`
  - `seed_universe(session) -> int` (idempotent upsert by `symbol`), `apply_risk_profile(session, profile: Literal['cautious','balanced','growth']) -> None` (creates/updates buckets `world`, `nasdaq100`, `tech` with the default percentages and preferred instruments from the seed's `"buckets"` section; sets setting `opportunity_cap_pct`)
  - `get_setting(session, key) -> object` (falls back to `DEFAULTS`), `set_setting(session, key, value) -> None` in `db.py`
- Seed JSON contents: core UCITS ETFs on EUR listings where available (VWCE.DE, EUNL.DE, SXR8.DE, VUAA.DE, SXRV.DE, EQQQ.DE, semiconductors/cyber/AI theme UCITS ETFs), and ~20 large liquid stocks (AAPL, MSFT, NVDA, GOOGL, AMZN, META, AVGO, TSM, AMD, ASML.AS, SAP.DE, ADBE, CRM, ORCL, NOW, PANW, CRWD, INTU, QCOM, TXN). Every entry `xtb_available: true` with tag `"verify-on-xtb"`. Bucket section: world→VWCE (alts EUNL), nasdaq100→SXRV (alts EQQQ), tech→a semiconductor UCITS ETF (alts: other theme ETFs + stocks).

- [ ] **Step 1: Failing tests:** `test_init_db_creates_tables_wal` (PRAGMA journal_mode == 'wal'); `test_seed_is_idempotent` (two calls → same row count, > 25); `test_seed_has_no_non_ucits_etf` (every `type=='etf'` has `ucits=True`); `test_apply_risk_profile_balanced` (targets 60/25/15, sum 100, `opportunity_cap_pct == 20`); `test_get_setting_falls_back_to_default`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement models, `init_db`, settings helpers, seed JSON, loader.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: database models and seed universe`.

### Task 3: Price sources and incremental cache

**Files:**
- Create: `backend/app/data/sources.py`, `backend/app/data/prices.py`
- Test: `backend/tests/data/test_prices.py`

**Interfaces:**
- Produces:
  - `class PriceSource(Protocol): name: str; def fetch_daily(self, symbol: str, start: date | None) -> pd.DataFrame` (columns `date, open, high, low, close, adj_close, volume`; empty DF = no data; raises `SourceError` on failure)
  - `YahooPriceSource` (yfinance `Ticker.history(start=..., auto_adjust=False)`, `period="max"` when start is None), `StooqPriceSource` (httpx CSV `https://stooq.com/q/d/l/?s={sym}&i=d`)
  - `refresh_prices(session, instrument: Instrument, sources: list[PriceSource]) -> RefreshResult(rows_added: int, source_used: str | None, error: str | None)` — start = last stored date + 1 day (None if empty); tries sources in order; upserts; updates `SourceStatus`; on all-fail keeps data and returns error.
  - `last_price_date(session, instrument_id) -> date | None`
- Retries: 2 attempts with 2 s backoff per source (patchable `sleep` for tests).

- [ ] **Step 1: Failing tests** using `FakeSource` classes: `test_backfill_when_empty_requests_full_history` (start is None); `test_incremental_requests_from_next_day`; `test_falls_back_to_second_source` (first raises `SourceError`, `source_used == "fake2"`); `test_all_sources_fail_keeps_existing_rows_and_records_status` (row count unchanged, `SourceStatus.last_error` set, `result.error` not None); `test_upsert_does_not_duplicate_dates`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: price sources with fallback and incremental cache`.

### Task 4: FX rates and quote normalisation

**Files:**
- Create: `backend/app/data/fx.py`
- Test: `backend/tests/data/test_fx.py`

**Interfaces:**
- Produces: `EcbFxSource.fetch(start: date | None) -> pd.DataFrame` (ECB SDMX CSV `https://data-api.ecb.europa.eu/service/data/EXR/D..EUR.SP00.A?format=csvdata`, columns `currency, date, eur_rate`); `refresh_fx(session, source) -> int`; `normalise_quote(price: float, instrument: Instrument) -> float` (divide by 100 when `quote_unit == 'minor'`, e.g. GBp); `to_eur(session, amount: float, currency: str, on: date) -> float` (EUR → unchanged; GBX treated as GBP after normalisation; uses latest rate on or before `on`; raises `FxMissing` if none).

- [ ] **Step 1: Failing tests:** `test_to_eur_usd` (rate 1.10 → 110 USD == 100 EUR); `test_to_eur_uses_previous_business_day` (weekend date); `test_normalise_pence` (1234 GBp → 12.34); `test_to_eur_missing_rate_raises`; `test_parse_ecb_csv_fixture` (recorded small CSV in `tests/fixtures/ecb.csv`).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: ECB FX and quote normalisation`.

### Task 5: Indicators, fundamentals and cheapness

**Files:**
- Create: `backend/app/analytics/indicators.py`, `backend/app/analytics/cheapness.py`, `backend/app/data/fundamentals.py`
- Test: `backend/tests/analytics/test_indicators.py`, `backend/tests/analytics/test_cheapness.py`, `backend/tests/data/test_fundamentals.py`

**Interfaces:**
- Produces (all take a price `pd.Series`/`DataFrame` indexed by date, ascending; return `None` when history is too short):
  - `sma(s, n) -> pd.Series`, `rsi(s, n=14) -> pd.Series` (Wilder), `drawdown_from_high(s, window=252) -> float | None` (percent, positive number), `high_52w(s) -> float | None`, `avg_volume(v, n=50) -> float | None`, `pct_rank(series, value) -> float | None` (0–100), `annual_volatility(s) -> float | None`, `max_drawdown(s) -> float | None`, `forward_returns(s, idx, horizons=(21,63,126,252)) -> dict[int, float | None]`
  - `cheapness_score(prices: pd.Series, pe_history: pd.Series | None, pe_now: float | None) -> CheapnessResult(score: float | None, components: dict[str, float], price_only: bool)` — components each 0–100 (100 = cheapest): `trend = 100 - pct_rank(price/SMA200 over full history, today)`, `drawdown = min(100, drawdown_from_high/30*100)`, `pe = 100 - pct_rank(pe_history, pe_now)` (only if ≥ 2 years of PE history); score = mean of available components; `price_only = 'pe' not in components`.
  - `refresh_fundamentals(session, instrument, fetcher=yahoo_fundamentals) -> None` storing `metrics` keys: `pe_ttm, revenue_growth_yoy, gross_margin, operating_margin, free_cash_flow, market_cap` (missing → null); for US stocks optionally enrich from SEC EDGAR companyfacts (User-Agent: generic `"personal-advisor/1.0 contact@example.invalid"` — no personal data). ETFs skipped.

- [ ] **Step 1: Failing tests:** `test_rsi_matches_reference` (known 20-value series → reference value to 2 decimals); `test_sma_short_history_returns_none_for_200`; `test_drawdown_from_high` (peak 100, now 75 → 25.0); `test_pct_rank_bounds`; `test_cheapness_price_only_when_no_pe`; `test_cheapness_short_history_uses_available_components` (150 rows → no `trend`, score from drawdown only); `test_refresh_fundamentals_skips_etf`; `test_refresh_fundamentals_stores_missing_as_null`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: indicators, cheapness score, fundamentals refresh`.

### Task 6: Trades, FIFO lots and holdings

**Files:**
- Create: `backend/app/portfolio/lots.py`
- Test: `backend/tests/portfolio/test_lots.py`

**Interfaces:**
- Produces:
  - `@dataclass Lot(instrument_id, buy_date, qty_open, cost_per_unit_eur, bucket_tag, trade_id)`
  - `build_lots(trades: list[Trade], fx: Callable[[float, str, date], float]) -> tuple[list[Lot], list[RealisedGain]]` — trades sorted by `(date, id)`; sells consume oldest lots first; `RealisedGain(sell_trade_id, buy_date, sell_date, qty, gain_eur, held_days)`; raises `OversellError` if a sell exceeds open qty.
  - `holdings(session, as_of: date) -> list[Holding]` with `Holding(instrument, qty, cost_eur, value_eur, unrealised_eur, bucket_tag, lots: list[Lot], next_tax_free_date: date | None, days_to_tax_free: int | None)`; tax-free date = `buy_date + 1 year + 1 day` (strictly more than one year), per lot; `next_tax_free_date` = earliest among lots not yet tax-free.
  - `add_trade(session, payload: TradeIn) -> Trade` validating no oversell (raises `OversellError`).

- [ ] **Step 1: Failing tests:** `test_fifo_partial_sell` (buy 10@100, buy 10@120, sell 15@130 → gains 300 + 50, remaining lot 5@120); `test_out_of_order_entry_sorted_by_date`; `test_oversell_raises`; `test_tax_free_date_is_after_one_year` (buy 2026-01-15 → 2027-01-16); `test_holdings_value_in_eur_with_usd_listing`; `test_fees_included_in_cost_basis`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: FIFO lots and holdings`.

### Task 7: Slovak tax estimates

**Files:**
- Create: `backend/app/portfolio/tax.py`
- Test: `backend/tests/portfolio/test_tax.py`

**Interfaces:**
- Consumes: `RealisedGain`, `Lot` (Task 6), `get_setting` (Task 2).
- Produces:
  - `estimate_sale_tax(gain_eur: float, buy_date: date, sell_date: date, ytd_short_term_gains_eur: float, other_income_eur: float, params: TaxParams) -> TaxEstimate(tax_eur, exempt: bool, reason: str)` — `sell_date >= tax_free_date(buy_date)` (same rule as Task 6, exported from `lots.py` as `tax_free_date(buy_date) -> date`) ⇒ exempt (until the €500,000 yearly cap); otherwise taxable amount = gain minus remaining part of the €500 yearly exemption; rate 19% up to threshold on (other_income + gains), 25% above; plus 15% health levy if toggle on.
  - `TaxParams.from_settings(session) -> TaxParams`
  - `wait_benefit(lot: Lot, price_now_eur: float, today: date, params) -> WaitBenefit(days_to_tax_free: int, tax_now_eur: float)`
  - `year_summary(session, year: int) -> YearSummary(short_term_gains_eur, long_term_gains_eur, estimated_tax_eur)`

- [ ] **Step 1: Failing tests:** `test_long_term_is_exempt`; `test_short_term_uses_500_exemption` (gain 1,000, ytd 0 → taxable 500 → 95.00); `test_exemption_already_used`; `test_25_percent_above_threshold` (split across threshold); `test_health_levy_toggle`; `test_wait_benefit_days`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: Slovak tax estimates`.

### Task 8: Deposit splitter

**Files:**
- Create: `backend/app/portfolio/splitter.py`
- Test: `backend/tests/portfolio/test_splitter.py`

**Interfaces:**
- Consumes: `holdings()` (Task 6), `cheapness_score()` (Task 5), `Bucket`/`BucketMember`.
- Produces: `plan_deposit(amount_eur: float, buckets: list[BucketState], min_order_eur: float, alt_margin: float) -> list[PlanLine]` (pure) and `plan_deposit_for(session, amount_eur) -> DepositPlan(lines, as_of, notes)` (loads state).
  - `BucketState(key, target_pct, core_value_eur, preferred: Candidate, alternatives: list[Candidate])`, `Candidate(instrument_id, symbol, cheapness: float | None)`
  - `PlanLine(bucket_key, instrument_id, symbol, amount_eur, reason: str)`
- Algorithm (only `bucket_tag == 'core'` holdings count):
```
T = sum(core_value) + amount
gap_b = max(0, target_b * T - core_value_b)
if sum(gap) >= amount: alloc_b = amount * gap_b / sum(gap)
else:                  alloc_b = gap_b + (amount - sum(gap)) * target_b
lines below min_order merge into the largest line (repeat until none);
if amount < min_order: single line to the bucket with the largest gap
instrument = alternative with highest cheapness if it exceeds preferred.cheapness by >= alt_margin
             (None cheapness never wins), else preferred
amounts rounded to cents; sum(lines) == amount exactly (rounding residue to largest line)
```

- [ ] **Step 1: Failing tests:** `test_empty_portfolio_uses_target_weights` (1,000 balanced → 600/250/150); `test_fills_underweight_first`; `test_small_lines_merge_into_largest`; `test_deposit_below_min_order_single_line`; `test_alternative_chosen_when_cheaper_by_margin`; `test_alternative_not_chosen_below_margin`; `test_opportunity_holdings_ignored`; `test_sum_equals_deposit_exactly`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: deposit splitter`.

### Task 9: Opportunity detectors

**Files:**
- Create: `backend/app/signals/base.py`, `backend/app/signals/detectors.py`
- Test: `backend/tests/signals/test_detectors.py`

**Interfaces:**
- Consumes: indicators (Task 5), holdings/tax (Tasks 6–7).
- Produces:
  - `@dataclass SignalResult(detector: str, instrument_id: int, score: float, reasons: list[str], metrics: dict, exit_target: float | None, stop: float | None, price_only: bool)`
  - `class Detector(Protocol): key: str; price_based: bool; def evaluate(self, ctx: InstrumentContext) -> SignalResult | None`
  - `InstrumentContext(instrument, prices: pd.DataFrame, fundamentals: dict | None, pe_history: pd.Series | None, params: dict)`
  - `REGISTRY: dict[str, Detector]` with keys `quality_dip`, `trend_breakout`, `oversold_quality`, `valuation_low` (instrument detectors) and portfolio-level functions `tax_free_milestone(holdings, today, params) -> list[SignalResult]`, `allocation_drift(buckets, params) -> list[SignalResult]`.
- Rules & scores (score clipped to 0–100; reasons are plain-language sentences including the numbers):
  - `quality_dip`: drawdown ≥ 20%; "fundamentals intact" = revenue_growth_yoy > 0 and operating_margin > 0 and free_cash_flow > 0 (ETFs: price above SMA200 one year ago counts as intact); score = 50 + (drawdown − 20) × 2.5; missing fundamentals for a stock ⇒ `price_only=True`, score − 10. Target = 52w high; stop = price × 0.85.
  - `trend_breakout`: close at new 52w high **or** SMA50 crossed above SMA200 in last 5 days, with volume ≥ 1.5 × 50d avg; score = 55 + min(30, (vol_ratio − 1.5) × 30) + 15 if both conditions. Target = price × 1.15; stop = max(SMA50, price × 0.92).
  - `oversold_quality`: RSI14 < 30 and close > SMA200; score = 60 + (30 − RSI) × 2. Target = SMA50; stop = SMA200 × 0.97.
  - `valuation_low`: cheapness components — stocks with ≥ 2y PE history: PE percentile ≤ 10; otherwise trend component ≥ 90 (`price_only=True`); score = 60 + (cheapness − 90) × 4 (clipped). Target/stop None (long-term idea).
  - `tax_free_milestone`: open lot with unrealised gain > 0 and `days_to_tax_free` ≤ 30; score 70; reason "tax-free on <date>".
  - `allocation_drift`: |actual − target| ≥ 5 pp for any core bucket; score = 50 + drift × 5; reason names the bucket and the next-deposit fix (never a sell).
  - Every detector returns None if fewer than 252 rows (except drift/tax) or if the instrument is not `xtb_available`.

- [ ] **Step 1: Failing tests** with synthetic price frames: one positive and one negative case per detector (12 tests), plus `test_short_history_returns_none`, `test_not_xtb_available_skipped`, `test_quality_dip_price_only_without_fundamentals`, `test_drift_never_suggests_sell`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: rule-based opportunity detectors`.

### Task 10: Detector backtests

**Files:**
- Create: `backend/app/signals/backtest.py`
- Test: `backend/tests/signals/test_backtest.py`

**Interfaces:**
- Consumes: `REGISTRY` (Task 9), `forward_returns` (Task 5).
- Produces: `backtest_detector(detector: Detector, prices: pd.DataFrame, instrument, params, step_days: int = 5) -> BacktestResult(signals: int, hit_rate: dict[int, float | None], avg_return: dict[int, float | None], first_date, last_date)` — walks history, calling `evaluate` on price-only contexts (`fundamentals=None`, `pe_history=None`) up to each date (no look-ahead); a fired signal suppresses re-firing for 14 days; hit = forward return > 0 at horizon 21/63/126/252. `backtest_summary(session, detector_key) -> BacktestResult` aggregated across the universe, cached in `Setting` key `backtest:{key}` with a `computed_at` timestamp, recomputed weekly by the worker.

- [ ] **Step 1: Failing tests:** `test_no_lookahead` (detector spy asserts the context's max date ≤ evaluation date); `test_cooldown_suppresses_refire`; `test_hit_rate_on_monotonic_rise_is_100`; `test_horizon_beyond_data_is_none`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: price-only detector backtests`.

### Task 11: Signal engine and position monitor

**Files:**
- Create: `backend/app/signals/engine.py`
- Test: `backend/tests/signals/test_engine.py`

**Interfaces:**
- Consumes: Tasks 3, 5, 6, 7, 9.
- Produces:
  - `evaluate_all(session, today: date) -> list[SignalEvent]` — for every `xtb_available` instrument with a last price within 5 trading days: build context, run REGISTRY; run portfolio detectors; skip if same `(detector, instrument)` has an event within 14 days; persist new `SignalEvent` with payload = `SignalResult` fields + `after_tax_eur` computed on the hypothetical €1,000 position at `exit_target` (short-term tax via `estimate_sale_tax` with buy_date = sell_date = today, ytd from `year_summary`) + `backtest` snapshot. Returns new events.
  - `monitor_positions(session, today: date, price_lookup) -> list[SignalEvent]` — for open lots from trades with `bucket_tag == 'opportunity'` and `target_price`/`stop_price`: create events `position_target_hit` (score 90) / `position_stop_hit` (score 95) with tax estimate and "tax-free in N days" if ≤ 60 days; same 14-day dedupe per trade.

- [ ] **Step 1: Failing tests:** `test_stale_instrument_skipped`; `test_dedupe_within_cooldown`; `test_payload_contains_after_tax_on_1000`; `test_target_hit_creates_sell_suggestion_for_opportunity_only` (a core lot with a target never produces an event); `test_stop_hit_mentions_days_to_tax_free`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: signal engine and position monitor`.

### Task 12: Notifications

**Files:**
- Create: `backend/app/notify/channels.py`, `backend/app/notify/policy.py`
- Test: `backend/tests/notify/test_policy.py`, `backend/tests/notify/test_channels.py`

**Interfaces:**
- Produces:
  - `class Channel(Protocol): key: Literal['pc','phone']; def send(self, title: str, body: str, url: str) -> None`
  - `WindowsToastChannel` (win11toast, click opens `url`), `NtfyChannel(server: str, topic: str)` (POST `{server}/{topic}`, headers `Title`, `Click`, `Priority: default`; topic auto-generated once as `advisor-` + 20 random url-safe chars and stored in settings `ntfy_topic`; server default `https://ntfy.sh`)
  - `format_message(event: SignalEvent, instrument) -> tuple[str, str]` — title `"{symbol}: {detector label}"`, body `"Score {score} · open the app for details"`; **no amounts**.
  - `should_send(event, settings, now: datetime, sent_today: int) -> bool` — master on, detector enabled (`notify_detectors` dict, default all true), score ≥ min, not in quiet hours (Europe/Bratislava, window may cross midnight), `sent_today < max_per_day`.
  - `dispatch(session, events: list[SignalEvent], channels: list[Channel], now) -> int` — highest scores first; per-channel enabled flags `notify_pc`, `notify_phone`; logs every attempt to `NotificationLog`; channel errors logged, never raised. Unsent events still appear in the in-app inbox.
  - `send_weekly_digest(session, channels, now)` (when `notify_weekly_digest` on: top 5 events of the week, titles only) and `send_deposit_reminder(...)` (when enabled, monthly on day 1).
  - `send_test(session, channel_key) -> bool` for the Settings "Send test" button.

- [ ] **Step 1: Failing tests:** `test_message_has_no_digits_except_score` (body/title contain no "€" and no amounts); `test_quiet_hours_cross_midnight` (23:00 and 07:00 blocked, 07:31 allowed); `test_daily_cap`; `test_disabled_detector_not_sent`; `test_master_off_sends_nothing`; `test_phone_off_pc_on_only_pc_called`; `test_channel_error_logged_not_raised`; `test_ntfy_posts_headers` (respx mock).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: notification channels and policy`.

### Task 13: Worker, analyst stub and launch scripts

**Files:**
- Create: `backend/app/jobs/worker.py`, `backend/app/analyst/base.py`, `start.ps1`, `install-autostart.ps1`
- Test: `backend/tests/jobs/test_worker.py`

**Interfaces:**
- Consumes: Tasks 3, 4, 5, 10, 11, 12.
- Produces:
  - `daily_update(session_factory, now)` — refresh FX, prices (all instruments), fundamentals (weekly, Mondays), then `evaluate_all`, `monitor_positions`, `dispatch`; each step isolated with try/except and logged in `SourceStatus`.
  - `intraday_check(session_factory, now)` — refresh watchlist + instruments with open opportunity positions, run `monitor_positions` + REGISTRY on them, dispatch.
  - `build_scheduler(session_factory) -> BackgroundScheduler` with cron jobs per Global Constraints (timezone Europe/Bratislava), weekly backtest recompute (Sunday 10:00), weekly digest (Sunday 18:00), deposit reminder (1st of month 09:00).
  - `run_worker()` CLI entry: `python -m app.jobs.worker` (first run: `init_db`, `seed_universe`, `apply_risk_profile('balanced')` if no buckets, backfill).
  - `class Analyst(Protocol): def analyse(self, event: SignalEvent) -> str | None`; `NoopAnalyst` returns None; engine calls it and stores result under `payload["analyst_note"]` when not None.
  - `start.ps1 [-Dev]`: prod = build frontend if `frontend/dist` missing, then run `uvicorn app.api.main:app --host 127.0.0.1 --port 8000` and the worker; `-Dev` = uvicorn `--reload` + `npm run dev`. `install-autostart.ps1` registers a Task Scheduler task "InvestmentAdvisor" at logon running `start.ps1` hidden; `-Remove` deletes it.

- [ ] **Step 1: Failing tests:** `test_daily_update_continues_after_price_failure` (fake failing source; evaluate still called); `test_scheduler_has_expected_jobs` (job ids and cron fields); `test_first_run_seeds_and_sets_profile`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Manual check: `pwsh ./start.ps1` starts both processes; `/api/health` returns ok.
- [ ] **Step 6:** Commit `feat: scheduler worker and launch scripts`.

### Task 14: REST API

**Files:**
- Create: `backend/app/api/routes_dashboard.py`, `routes_instruments.py`, `routes_signals.py`, `routes_portfolio.py`, `routes_settings.py`, `backend/app/api/schemas.py`; Modify: `backend/app/api/main.py`
- Test: `backend/tests/api/test_routes.py`

**Interfaces:**
- Consumes: everything above. DB dependency `get_session` overridable in tests.
- Produces (all under `/api`, JSON, Pydantic schemas in `schemas.py`):
  - `GET /dashboard` → `{portfolio: {value_eur, cost_eur, unrealised_eur, allocation: [{bucket_key, name, target_pct, actual_pct}], opportunity_pct, opportunity_cap_pct, cap_exceeded}, top_ideas: [SignalOut], sources: [{source, last_success, last_failure, last_error}], data_as_of}`
  - `POST /deposit-plan {amount_eur}` → `DepositPlan`
  - `GET /instruments?type=&theme=&ucits=&accumulating=&currency=&min_score=&q=` → list with latest price, 1y return, cheapness, top signal score
  - `GET /instruments/{id}` → detail incl. fundamentals, cheapness components; `GET /instruments/{id}/prices?range=1M|6M|1Y|5Y|MAX` → `[{date, open, high, low, close, volume, sma50, sma200, rsi14, drawdown}]`; `PATCH /instruments/{id}` (xtb_available, on_watchlist, theme, tags); `POST /instruments` (add by Yahoo symbol: validates by fetching, then backfills)
  - `GET /signals?status=` ; `PATCH /signals/{id} {status}` ; `GET /backtests` → per-detector summaries
  - `GET /portfolio` → holdings with lots and tax-free dates; `POST /trades` (422 on oversell) ; `DELETE /trades/{id}` ; `GET /tax/{year}`
  - `GET /settings` / `PUT /settings` (validated keys only) ; `GET/PUT /buckets` (targets must sum to 100 → else 422) ; `POST /settings/risk-profile {profile}` ; `POST /notify/test {channel}`
  - Static: mount `frontend/dist` at `/` with SPA fallback when the folder exists.

- [ ] **Step 1: Failing tests** (TestClient + in-memory DB with seeded fixture prices): one happy-path test per endpoint group, plus `test_trade_oversell_returns_422`, `test_buckets_must_sum_to_100`, `test_settings_rejects_unknown_key`, `test_dashboard_reports_failed_source`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: REST API`.

### Task 15: Frontend foundation and design system

**Files:**
- Create: `frontend/` (Vite React TS), `frontend/src/lib/api.ts`, `frontend/src/lib/format.ts`, `frontend/src/components/AppShell.tsx`, `StatCard.tsx`, `ScorePill.tsx`, `FreshnessBadge.tsx`, `Disclaimer.tsx`, `frontend/src/App.tsx`
- Test: `frontend/src/lib/format.test.ts`, `frontend/src/components/FreshnessBadge.test.tsx`

**Interfaces:**
- Consumes: Task 14 endpoints (Vite dev proxy `/api` → `http://127.0.0.1:8000`).
- Produces: typed client functions mirroring Task 14 (`getDashboard()`, `planDeposit(amount)`, `listInstruments(filters)`, `getInstrument(id)`, `getPrices(id, range)`, `listSignals(status?)`, `updateSignal(id, status)`, `getPortfolio()`, `addTrade(t)`, `deleteTrade(id)`, `getTax(year)`, `getSettings()`, `saveSettings(s)`, `getBuckets()`, `saveBuckets(b)`, `setRiskProfile(p)`, `testNotify(ch)`, `getBacktests()`); TanStack Query hooks of the same names prefixed `use`; `formatEur(n)` (`sk-SK` locale, "€" suffix style `1 234,56 €`), `formatPct(n)`, `formatDate(d)`; routes `/`, `/ideas`, `/explore`, `/instrument/:id`, `/portfolio`, `/settings`.
- **Use the `frontend-design` skill** to define the visual language before building components: dark-first finance aesthetic with a light theme toggle, Tailwind v4 tokens, shadcn/ui primitives, responsive layout (sidebar on desktop, bottom nav on mobile).

- [ ] **Step 1:** Scaffold Vite React TS; add Tailwind v4, shadcn/ui, TanStack Query, react-router, lightweight-charts, recharts, vitest, @testing-library/react.
- [ ] **Step 2: Failing tests:** `formatEur(1234.5) === "1 234,50 €"` (normalise NBSP in assertion); `FreshnessBadge` shows "stale" styling when `data_as_of` older than 5 days and "source failed" when `last_failure > last_success`.
- [ ] **Step 3:** Run `npm test -- --run` → FAIL. **Step 4:** Implement (invoke `frontend-design` skill for shell + components). **Step 5:** Run → PASS; `npm run build` succeeds.
- [ ] **Step 6:** Commit `feat: frontend foundation and design system`.

### Task 16: Dashboard and deposit planner

**Files:**
- Create: `frontend/src/pages/Dashboard.tsx`, `frontend/src/components/DepositPlanner.tsx`, `AllocationChart.tsx`
- Test: `frontend/src/components/DepositPlanner.test.tsx`

**Interfaces:** Consumes `useDashboard`, `planDeposit`.

Dashboard: portfolio value/cost/unrealised stat cards, allocation donut (target vs actual per bucket, Recharts), opportunity-share bar with cap warning, top 5 ideas (ScorePill + one-line reason, link to detail), sources freshness, Disclaimer. DepositPlanner: amount input (EUR) → list of "Buy €A of SYMBOL (exchange, currency)" lines with reason and a "copy" button; empty state explains first-deposit behaviour.

- [ ] **Step 1: Failing test:** entering 1000 and submitting renders three lines whose amounts sum to `1 000,00 €` (mocked client).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement with `frontend-design`. **Step 4:** Run → PASS.
- [ ] **Step 5:** Visual check in browser at desktop and 390 px width (use `run` skill / screenshot).
- [ ] **Step 6:** Commit `feat: dashboard and deposit planner`.

### Task 17: Explore and instrument detail

**Files:**
- Create: `frontend/src/pages/Explore.tsx`, `frontend/src/pages/Instrument.tsx`, `frontend/src/components/PriceChart.tsx`, `DrawdownChart.tsx`, `BacktestTable.tsx`
- Test: `frontend/src/components/PriceChart.test.tsx`

**Interfaces:** Consumes `useInstruments`, `useInstrument`, `usePrices`, `useBacktests`, `updateInstrument`.

Explore: filter bar (type, theme, UCITS, accumulating, currency, min score, search), sortable table with sparkline, "add instrument" dialog (Yahoo symbol). Instrument: header (name, symbol, exchange, currency, TER, domicile, acc/dist, XTB-available toggle, watchlist toggle), lightweight-charts candlestick/area with SMA50/SMA200 overlays + volume + RSI pane, range tabs 1M/6M/1Y/5Y/MAX, drawdown chart, cheapness breakdown with "price-only" label, fundamentals table, signal history with backtest stats.

- [ ] **Step 1: Failing test:** `PriceChart` switches range → calls `getPrices(id, "5Y")`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement with `frontend-design`. **Step 4:** Run → PASS.
- [ ] **Step 5:** Visual check (desktop + mobile).
- [ ] **Step 6:** Commit `feat: explore and instrument detail`.

### Task 18: Ideas inbox, portfolio & tax, settings

**Files:**
- Create: `frontend/src/pages/Ideas.tsx`, `Portfolio.tsx`, `Settings.tsx`, `frontend/src/components/TradeForm.tsx`, `SignalCard.tsx`
- Test: `frontend/src/components/TradeForm.test.tsx`, `frontend/src/pages/Settings.test.tsx`

**Interfaces:** Consumes signals, portfolio, tax, settings, buckets, testNotify hooks.

Ideas: cards with reasons, metrics, target/stop, after-tax on €1,000, backtest hit rate, actions seen/dismiss/"I bought this" (opens TradeForm prefilled: `bucket_tag='opportunity'`, signal id, target, stop). Portfolio: holdings table with lots, "tax-free in N days", realised gains, year tax summary, trade list with delete. Settings: risk profile, bucket targets (must total 100%, preferred/alternative instruments), notifications (master, PC, phone, per-detector, min score, quiet hours, max/day, weekly digest, deposit reminder, ntfy server/topic shown with QR/link to subscribe + "Send test"), detector thresholds, tax params, hypothetical position size.

- [ ] **Step 1: Failing tests:** TradeForm shows API 422 oversell message inline; Settings blocks save when bucket targets ≠ 100 and shows the sum.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement with `frontend-design`. **Step 4:** Run → PASS.
- [ ] **Step 5:** Visual check (desktop + mobile).
- [ ] **Step 6:** Commit `feat: ideas, portfolio and settings pages`.

### Task 19: Docs and end-to-end verification

**Files:**
- Create: `README.md`, `docs/deploy-cloud.md`

- [ ] **Step 1:** `README.md`: what it is, disclaimer, prerequisites, first run (`start.ps1`), autostart, how to subscribe phone to ntfy topic, how to verify `xtb_available`, where data lives, backup (`data/advisor.db`), how to add the AI analyst later.
- [ ] **Step 2:** `docs/deploy-cloud.md` per spec §10: Docker Compose layout, Tailscale (recommended), Cloudflare Tunnel + Access alternative, app login (passkey/TOTP) to add, HTTPS, secrets, encrypted nightly backups, update policy.
- [ ] **Step 3:** E2E: fresh `data/`, run worker first-run (real network) → prices backfilled for the universe, `GET /api/dashboard` returns non-empty allocation and sources; open UI, run deposit plan €500, view an instrument chart MAX, send a test notification to PC and phone.
- [ ] **Step 4:** Full test suites: `backend/.venv/Scripts/python -m pytest backend/tests -q` and `npm test -- --run` → all pass.
- [ ] **Step 5:** Commit `docs: readme and cloud deployment guide`.
