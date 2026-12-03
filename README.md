# Investment Advisor

A personal, local app that helps one private investor (EUR, XTB broker, Slovakia) keep a long-term
plan on track. It watches prices, shows how your portfolio compares with your target mix, suggests how to
split your next deposit, and sends a rare, ranked alert when something may deserve a look.

It runs on your own Windows PC. Nothing is sent anywhere except requests for public price data and,
if you switch it on, notifications to your phone.

> **Not financial advice.** This app gives ideas and estimates based on past prices and simple rules.
> Prices can be delayed, wrong or missing. Past performance does not predict the future, and every
> investment can lose money. You make every decision and place every order yourself, in XTB.
> The app never trades for you.

## What you need

- Windows 11
- Python 3.12
- Node.js (current LTS) and npm
- PowerShell 7 (`pwsh`)
- Internet access (for free price data from Yahoo Finance, Stooq and the European Central Bank)

## First-time setup

Open PowerShell in the project folder and run these once:

```powershell
python -m venv backend/.venv
backend/.venv/Scripts/python -m pip install -e "backend[dev]"
cd frontend
npm ci
cd ..
```

## Start the app

```powershell
pwsh ./start.ps1
```

If the built web page (`frontend/dist`) is missing, `start.ps1` runs `npm ci` and the build for you first,
which takes a minute.

Then open <http://127.0.0.1:8000> in your browser. Press Ctrl+C in the window to stop it.

**The very first start downloads about 10 years of prices for every instrument in the starting list.**
This can take several minutes. The page may look empty until it finishes; the "Data as of" badge and the
data-source status on the Dashboard show what has arrived. Later starts are quick.

The app only listens on your own computer (127.0.0.1). Other devices on your network cannot reach it.

## Start automatically when you log in

```powershell
pwsh ./install-autostart.ps1            # add
pwsh ./install-autostart.ps1 -Remove    # remove
```

This creates a Windows Scheduled Task called "InvestmentAdvisor" that runs the app hidden at logon.

## Notifications

The app can notify you on the PC (a Windows pop-up) and on your phone. Alerts are limited on purpose:
only high-scoring ones, at most 3 a day by default, and none during quiet hours (22:00 to 07:30).
All of this can be changed in **Settings**.

### Phone (ntfy)

1. Install the **ntfy** app on your phone (Android or iPhone).
2. In this app, open **Settings**, then Notifications, and press **Send test to phone**. The first press
   creates a random private topic name and shows it in the "ntfy topic" box (use the eye button to reveal
   it, or the copy button).
3. In the ntfy app, choose "Subscribe to topic" and enter that exact topic name. Keep the default
   server (`ntfy.sh`).
4. Press **Send test to phone** again. The test message should arrive on your phone.

**Keep the topic name secret.** On the public ntfy.sh server the topic name is the only protection:
anyone who knows it can read your alerts. Alerts do not contain account data, but treat it like a
password. If you want more privacy, you can run your own ntfy server and enter its address in Settings.

### Turning notifications off

In **Settings**, turn off **Notifications on** to stop everything, or turn off just **This PC** or
**Phone**. You can also switch off individual alert types and the weekly digest.

## Check that an instrument is really available on XTB

The app only suggests instruments that are marked as available at XTB. The starting list is a best
guess, so check it yourself:

1. In XTB, search for the instrument by its name or symbol.
2. Only choose **UCITS** ETFs. As an EU retail client you cannot buy US-domiciled ETFs.
3. Prefer a listing traded in **EUR**, to avoid currency conversion costs.
4. On the instrument's page in the app, set the **Available on my XTB account** switch to match what you found.

An instrument that is not marked available never appears in ideas.

## Where your data lives, and backups

Everything is stored in one file: `data/advisor.db` (inside the project folder). It holds your trades,
settings and downloaded prices. The `data/` folder is not part of git.

To back up: stop the app, then copy `data/advisor.db` (and any `advisor.db-wal` / `advisor.db-shm` files
next to it, if present) to a safe place such as a USB drive or encrypted cloud folder. To restore, put the
file back in `data/` while the app is stopped. Your trades are the only data you cannot download again,
so back up after you record trades.

## Slovak tax note

The Portfolio page shows tax **estimates** based on the rules the app knows (19% / 25% bands, the one-year
holding rule that can make a sale tax-free, and the yearly exemptions). They are a planning aid, not tax
advice and not a tax return. Rules change and your situation may differ (for example other income or
health-insurance levies). Check with a tax advisor before you rely on any figure.

## Adding the AI analyst later (optional, not included)

The app has a placeholder where an AI "second opinion" can plug in. Today it does nothing. The idea is
that for each alert, an AI model reads recent news and writes a short note: why it happened, why now, and
what could go wrong.

To add it, a developer writes a small class that matches the `Analyst` protocol in
`backend/app/analyst/base.py`:

```python
class Analyst(Protocol):
    def analyse(self, event: SignalEvent) -> str | None: ...
```

and uses it in the worker (`backend/app/jobs/worker.py`) in place of `NoopAnalyst`. It needs an API key
from Anthropic (Claude API), kept in an environment variable, never in the code.

Rough running cost, depending on how many alerts you get:

| Model  | Approximate cost |
|--------|------------------|
| Haiku  | about $1 per month |
| Sonnet | about $5 to $18 per month |
| Opus   | about $11 to $36 per month |

## Troubleshooting

- **The Dashboard says a data source failed or data is old.** The app shows this on purpose instead of
  hiding it. Free sources are unofficial: Yahoo Finance in particular sometimes blocks or rate-limits
  requests, and a ticker can change or disappear. The app retries and falls back to Stooq, and the
  daily update runs again on its own. If one instrument keeps failing, its Yahoo symbol may be wrong;
  check it on the instrument page.
- **The page is empty right after the first start.** The first download is still running. Wait a few
  minutes and refresh.
- **`start.ps1` says the venv is missing.** Run the first-time setup above.
- **No PC pop-up.** Check Windows notification and Focus Assist settings.
- **Port 8000 is already in use.** Another copy is running; stop it first.

## Developing

```powershell
pwsh ./start.ps1 -Dev                      # auto-reload, plus the Vite dev server
backend/.venv/Scripts/python -m pytest backend/tests -q
cd frontend; npm test -- --run; npm run build; npx oxlint
```

Moving this to a server one day is described in [docs/deploy-cloud.md](docs/deploy-cloud.md).
