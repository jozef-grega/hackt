# Personal Investment Advisor — Design

Date: 2026-12-03 · Status: draft for approval

## 1. Intent

A personal, locally-run web app that tells its owner **where to put money next** and **when something
worth a look shows up**, so they can act on it manually in their XTB account.

- Owner: a single private investor, tax resident in **Slovakia**, EUR-based, no XTB account yet.
- Horizon: **~10-year wealth building** with irregular deposits ("when I have money to put in"), plus
  occasional **shorter moves** (weeks–months) when a real opportunity appears.
- Focus: technology (individual companies and ETFs) but not limited to it.
- The app advises; the human decides and trades. It never connects to XTB.

## 2. Goals

1. **Core advice (long-term):** maintain a target allocation; when the owner enters "I have €X to invest",
   produce a concrete split across instruments, favouring underweight positions and those cheap vs. their
   own history.
2. **Opportunity alerts (shorter moves):** rule-based signals that detect notable setups, each explained in
   plain language with risk, suggested exit levels, and after-tax outcome.
3. **Data & history:** pull current and long historical data (10y+ where available) from free sources,
   cache it in a local DB, and refresh incrementally.
4. **Charts & trends:** interactive price charts with indicators, drawdown, valuation-vs-history, allocation
   and performance charts.
5. **Notifications:** Windows desktop notifications + phone push. **Every channel and every alert type can
   be switched off**; quiet hours; minimum-score threshold; daily cap.
6. **Only buyable instruments:** suggestions are limited to instruments an EU retail investor can buy on
   XTB — real stocks and **UCITS ETFs** (no US-domiciled ETFs, no CFDs). Prefer EUR listings to avoid FX fees.
7. **Slovak tax awareness:** track holding lots, show "tax-free in N days" (1-year rule for regulated-market
   securities), estimate tax on short-term gains, prefer accumulating ETFs.
8. **Modern UI**, built with the `frontend-design` plugin.
9. **Future cloud path documented** (not built): secure access from other devices.

## 3. Non-goals

- No XTB connection, no order placement, no broker credentials stored.
- No CFDs, leverage, options, short selling, or crypto suggestions.
- No tax filing — only estimates and a trade log that helps with it.
- No multi-user support.
- No AI/LLM analysis in v1 (see §9, prepared as a pluggable extension).
- Not a real-time trading terminal; delayed/end-of-day data is acceptable.

## 4. Anti-goals (would be a failure even if it "works")

- **Alert spam** that pushes the owner into over-trading. Alerts must be rare, ranked and capped.
- Suggesting something **not buyable** on XTB as an EU retail client.
- **Hiding risk** or using certainty language ("will rise"). Every suggestion shows downside and a
  standing "not financial advice" note.
- Silent stale data: if a source fails, the UI must show data age and the failure, never pretend.
- Short-term ideas crowding out the long-term plan (default: opportunity bucket capped at a configurable
  share of the portfolio, default 20%).

## 5. Constraints

- Runs locally on Windows 11; backend binds **127.0.0.1 only**.
- Free data sources only in v1 (optional free API keys may be added via settings).
- Free sources are unofficial/rate-limited (e.g. Yahoo via `yfinance`) → caching, retries, a fallback source,
  and backoff are mandatory. Respect providers' terms; no aggressive scraping.
- XTB has no public API (xAPI shut down in 2025) → the "available on XTB" flag is curated data, editable by
  the owner.
- Tax rules are configurable parameters, not hard-coded truths; the UI recommends confirming with a tax advisor.

## 6. Approaches considered

| # | Approach | Trade-off | Decision |
|---|----------|-----------|----------|
| 1 | **Python backend (FastAPI) + React/TypeScript frontend** | Best finance/data ecosystem (pandas, yfinance, indicators) + best-in-class modern UI; two languages | **Chosen** by owner |
| 2 | All-TypeScript (Next.js) | One language, but weaker finance libraries → reimplementing analytics | Rejected |
| 3 | Python-only (Streamlit) | Fastest, but dated look and awkward background alerts | Rejected (fails "modern UI") |

AI analyst: owner chose **rules-only (A)** for now; Claude-based analyst (B) to be added later on request.

## 7. Architecture

```
xtb/
  backend/        Python 3.12, FastAPI, SQLAlchemy 2 + SQLite (WAL), APScheduler, pandas
    app/
      api/        REST endpoints consumed by the UI
      data/       source adapters (prices, fx, fundamentals, etf metadata) + cache layer
      signals/    rule engine: core advice + opportunity detectors + backtests
      portfolio/  holdings, lots (FIFO), tax estimates, allocation
      notify/     channels (windows toast, ntfy push), rules (quiet hours, caps, toggles)
      jobs/       scheduled refresh + signal evaluation
    seed/         curated instrument universe (JSON)
    tests/
  frontend/       React + Vite + TypeScript, Tailwind CSS v4, shadcn/ui, TanStack Query,
                  TradingView Lightweight Charts (price), Recharts (other charts)
  docs/
    deploy-cloud.md   future cloud deployment guide
  start.ps1       one-command start
```

- In production mode the backend serves the built frontend at `http://127.0.0.1:8000`.
- A background process runs scheduled jobs; a Windows Task Scheduler entry (created by an optional
  `install-autostart.ps1`) starts it at login so alerts work without the browser open.
- Python environment managed with `uv`; frontend with `npm`.

### 7.1 Data sources

| Data | Primary | Fallback / notes |
|------|---------|------------------|
| Daily OHLCV, full history | Yahoo Finance via `yfinance` | Stooq CSV |
| FX (EUR base) | ECB reference rates | Yahoo FX |
| Stock fundamentals | `yfinance` (ratios, financials) | SEC EDGAR companyfacts (US issuers) |
| ETF metadata (TER, domicile, accumulating/distributing, index, listings/tickers per exchange & currency) | Curated seed JSON | Owner-editable in UI |
| Benchmarks | MSCI World / Nasdaq-100 / S&P 500 UCITS ETFs as proxies | — |

### 7.2 Local database (SQLite)

Main tables: `instrument` (ticker, exchange, currency, type stock/etf, domicile, ucits, xtb_available,
accumulating, ter, sector/theme, tags), `price_daily` (instrument, date, OHLCV, adj_close),
`fundamental_snapshot` (instrument, date, metrics JSON), `fx_daily`, `signal_event` (detector, instrument,
date, score, payload JSON, status new/seen/dismissed/acted), `trade` (manual entry: date, instrument, qty,
price, fees, currency), `target_allocation`, `settings`, `notification_log`, `source_status`
(last success/failure per source).

Refresh: first run backfills max history for the universe; afterwards incremental daily update after
US close (~22:30 CET) and an optional intraday check every 30 min in market hours for the watchlist.

### 7.3 Instrument universe (seed)

A curated starting list, all marked `xtb_available` = to be verified by owner:
- **Core UCITS ETFs:** all-world (e.g. VWCE), S&P 500 (e.g. CSPX/SXR8, VUAA), Nasdaq-100 (e.g. CNDX/SXRV,
  EQQQ), developed world (e.g. IWDA/EUNL), plus tech themes (semiconductors, cybersecurity, AI/robotics,
  cloud). EUR listings preferred.
- **Stocks:** large, liquid tech and quality names (US: mega-cap tech, semis, software; EU: e.g. ASML, SAP).
- Owner can add/remove instruments and toggle `xtb_available`.

## 8. Behaviour

### 8.1 Core advice — "I have €X to invest"

1. Owner sets a target allocation once (onboarding proposes a default, e.g. 60% all-world, 25% Nasdaq-100,
   15% tech theme/stocks; fully editable) and a risk profile.
2. On a deposit amount, the engine computes current vs. target weights (EUR, using latest prices/FX) and
   splits the money to reduce drift; within ties it tilts toward instruments that are cheap vs. their own
   history (distance from 200-day MA, drawdown from high, for stocks P/E percentile over 10y).
3. Respects a minimum order size (configurable, default €25) and whole/fractional shares setting.
4. Output: a list "buy €A of X (EUR listing, ticker on XTB)", with the reasoning shown.
5. Optional reminder notification on a chosen cadence (e.g. monthly) — off by default.

### 8.2 Opportunity detectors (rule-based)

Each detector returns `score 0–100`, plain-language reasons, key metrics, suggested exit/stop levels, and
risk stats (volatility, max drawdown). Initial set:

| Detector | Idea |
|----------|------|
| Quality dip | Price ≥ X% below 52w high while fundamentals intact (revenue growth, margins, positive FCF) |
| Trend breakout | New 52w high / golden cross (50 > 200 DMA) with above-average volume |
| Oversold quality | RSI(14) < 30 on an instrument above its long-term trend |
| Valuation low | Stock P/E or ETF price-vs-trend in bottom decile of own 10y history |
| Tax-free milestone | A holding with gains crosses (or is within N days of) the 1-year holding mark |
| Allocation drift | Portfolio drifts > threshold from target |

- Every detector is **backtested on stored history**; the UI shows its historical hit rate and average
  forward return over 1/3/6/12 months, so the owner can judge how much to trust it. Thresholds configurable.
- Alerts are de-duplicated (same detector + instrument not re-sent within a cooldown).

### 8.3 Portfolio & tax

- Manual trade entry in v1 (XTB statement import is a later item).
- FIFO lots; unrealised P/L in EUR; days held per lot; "tax-free on <date>".
- Short-term gain estimate using configurable rates (defaults: 19%/25% income tax brackets, optional health
  insurance levy toggle, yearly exemption amount) — labelled as estimate.

### 8.4 Notifications

- Channels: **Windows toast** and **ntfy** push (phone app; random unguessable topic generated at setup;
  self-hosted ntfy server URL configurable).
- Controls: master on/off, per channel on/off, per detector on/off, minimum score, quiet hours, max alerts/day,
  weekly digest option. Every notification links to the alert detail in the app.
- Notification content never contains holdings amounts (privacy on lock screens) — only instrument + signal.

### 8.5 UI (built with frontend-design)

Pages: **Dashboard** (portfolio value & allocation, next-deposit planner, top ideas, data freshness),
**Ideas/Alerts** inbox, **Explore** (screener with filters: type, theme, UCITS, accumulating, currency,
score), **Instrument detail** (chart 1M→Max with MA/RSI/volume, drawdown chart, fundamentals, signal history
and backtest stats), **Portfolio & tax**, **Settings** (allocation, notifications, data sources, tax params,
universe). Dark/light theme, responsive (usable on a phone later).

## 9. Prepared extension: AI analyst (not built in v1)

A `analyst` interface in the backend with a no-op implementation. Later: Claude reads recent news/filings
for triggered alerts and writes a "why/why now/what could go wrong" note. Owner was quoted rough cost
(Haiku ≈ $1/mo, Sonnet ≈ $5–18/mo, Opus ≈ $11–36/mo depending on alert volume).

## 10. Future cloud deployment (documented in `docs/deploy-cloud.md`, not built)

- Containerise with Docker Compose (backend + built frontend + SQLite volume, or Postgres).
- Recommended personal option: **Tailscale** — app reachable only from owner's devices, no public ports.
- Alternative: small VPS / Azure Container Apps behind **Cloudflare Tunnel + Cloudflare Access** (SSO/MFA).
- Plus: app-level login (passkey/TOTP), HTTPS only, secrets in env/secret store, encrypted nightly backups,
  dependency updates.

## 11. Quality

- Signal engine, allocation splitter and tax/lot logic covered by unit tests with fixed fixture data
  (no network in tests).
- Source adapters tested against recorded responses.
- Visible "not financial advice" note and data timestamps everywhere advice appears.

## 11a. Owner decisions (from review)

- **Allocation by category (bucket).** Target mix is set per category (e.g. world / Nasdaq-100 / tech).
  Each category has one **preferred instrument** plus optional alternatives. Deposits go to the preferred
  instrument unless an alternative in the same category is notably cheaper vs. its own history (configurable
  margin), in which case the split names the alternative with the reason.
- **Position tracking for opportunity trades.** When the owner records a trade from an alert, the app stores
  its target and stop levels and the linked signal. A monitoring job (daily + intraday watchlist check) alerts
  when target/stop is hit or the 1-year tax-free date approaches.
- **Sells only for opportunity positions.** The app suggests selling only at target/stop on opportunity
  positions, showing estimated tax (incl. "wait N days to be tax-free" where relevant). The core is
  rebalanced **only via new deposits**, never by selling.

## 11b. Builder's calls (settled during review, owner may override)

- **Fundamentals history:** free sources give ~4y for most names and nothing long for EU issuers. Live
  detectors use the latest fundamentals; **backtests use only the price-based part** of each detector
  (no look-ahead bias). Where fundamentals are missing, the detector falls back to a price-only proxy and
  the UI labels it "price-only". The 10y P/E percentile uses whatever history exists and shows its span.
- **Core vs. opportunity:** each trade carries a `bucket` tag (`core` / `opportunity`), defaulting to
  `opportunity` when entered from an alert and `core` otherwise; editable. The 20% opportunity cap is a
  **warning**, not a block. Opportunity positions are excluded from the deposit splitter.
- **Risk profile** (cautious / balanced / growth) only presets the default allocation and the opportunity
  cap (10% / 20% / 30%); nothing else.
- **After-tax outcome in alerts** is computed on a hypothetical position size (setting, default €1,000), shown
  in the app only — never in notifications.

## 12. Left to the builder

Exact library versions, DB schema details/migrations (Alembic), API shapes, chart styling details,
indicator parameter defaults within the ranges above, seed list contents (within §7.3), project
scripts, and the precise default allocation numbers (owner edits them anyway).
