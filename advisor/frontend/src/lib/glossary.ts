// Plain-language explanations of the financial terms on screen, shown by <Term> and <TermHint>.
// Written for someone who isn't a finance professional: what it is, then why it matters here.

export interface GlossaryEntry {
  /** Heading of the bubble: the term, spelled out where it's an abbreviation. */
  title: string
  /** What it means, in a sentence or three. */
  body: string
  /** Optional: how this app uses it. */
  inApp?: string
}

export const GLOSSARY = {
  // Instruments
  etf: {
    title: "ETF (exchange-traded fund)",
    body: "A fund that holds many shares at once, for example all 100 companies of the Nasdaq-100, and trades on a stock exchange like a single share. One purchase spreads your money across all of them, so one company doing badly hurts much less.",
  },
  ucits: {
    title: "UCITS",
    body: "An EU rulebook for investment funds. A UCITS fund must spread its money, keep it with an independent custodian and publish a key information document.",
    inApp: "As an EU retail investor you can generally buy only UCITS ETFs (US-listed funds such as QQQ aren't offered to you), so the app suggests only UCITS funds.",
  },
  accumulating: {
    title: "Accumulating or distributing",
    body: "What a fund does with the dividends of the companies it holds. Accumulating (Acc) funds reinvest them for you, so the fund's price grows instead of you getting cash. Distributing (Dist) funds pay them out to your account.",
    inApp: "For slowly building wealth over years, accumulating is usually the simpler choice.",
  },
  ter: {
    title: "TER (total expense ratio)",
    body: "The yearly running cost of a fund, as a share of the money you have in it. A TER of 0.20% costs about €2 a year per €1,000 invested. It's taken from the fund's price automatically, so you never get a bill. Lower is better.",
  },
  domicile: {
    title: "Domicile",
    body: "The country where a fund is legally based. Many European ETFs are based in Ireland or Luxembourg. It affects how much tax is withheld on the dividends the fund receives, not the tax you pay.",
  },
  gbp: {
    title: "GBp (pence)",
    body: "London-listed prices are often quoted in pence, not pounds. 1,250 GBp is £12.50.",
  },
  return_1y: {
    title: "1-year return",
    body: "How much the price has changed over the last 12 months, in percent.",
  },

  // Price and trend
  sma50: {
    title: "50-day average",
    body: "The average closing price over the last 50 trading days, about two and a half months. It smooths out daily noise and shows the medium-term direction.",
  },
  sma200: {
    title: "200-day average",
    body: "The average closing price over the last 200 trading days, about ten months. It's the most common way to read the long-term trend: a price above it is generally rising, below it generally falling.",
  },
  rsi: {
    title: "RSI (relative strength index)",
    body: "A 0 to 100 gauge of how strongly the price has moved recently, usually over the last 14 trading days. Below 30 is called oversold: it fell fast and often partly bounces back. Above 70 is overbought. It's a hint about momentum, not a promise.",
  },
  volume: {
    title: "Volume",
    body: "How many shares changed hands that day. A price move on much higher volume than usual means many investors are behind it, which makes the move more meaningful.",
  },
  high52: {
    title: "52-week high",
    body: "The highest closing price of the last 12 months.",
  },
  drawdown: {
    title: "Drawdown",
    body: "How far the price is below its earlier peak, in percent. −20% means it's 20% below its highest point of the past year. The chart shows how deep past falls went and how long they took to recover.",
  },
  max_drawdown: {
    title: "Deepest fall on record",
    body: "The biggest drop from a peak to the lowest point after it, over the whole stored price history. It shows how much you could have been down at the worst moment, which helps judge whether you could live with holding it.",
  },
  volatility: {
    title: "Volatility",
    body: "How much the price usually swings in a year. 25% means a typical year can easily end about 25% above or below where it started. Higher volatility means bigger ups and downs, so more risk.",
  },

  // Company figures
  pe: {
    title: "P/E (price-to-earnings ratio)",
    body: "The share price divided by the company's profit per share over the last 12 months (trailing). A P/E of 25 means you pay €25 for each €1 of yearly profit. Fast-growing companies usually have a higher P/E, and loss-making companies have no meaningful P/E.",
    inApp: "That's why the app compares a company with its own past P/E rather than with other companies.",
  },
  pe_history: {
    title: "P/E against its own history",
    body: "Where today's P/E sits within the company's own P/E range over the past years. \"Lowest 10%\" means the shares have rarely been this cheap compared with the profits behind them.",
  },
  revenue_growth: {
    title: "Revenue growth",
    body: "How much the company's sales grew compared with the same period a year earlier.",
  },
  gross_margin: {
    title: "Gross margin",
    body: "The share of each euro of sales left after the direct cost of making the product or service. Software companies often keep 60% or more; a high margin usually means pricing power.",
  },
  operating_margin: {
    title: "Operating margin",
    body: "The share of sales left as profit after all running costs, such as staff, research and marketing, before interest and tax.",
  },
  free_cash_flow: {
    title: "Free cash flow",
    body: "The cash the business made in the last year after paying for its investments. Positive means it can fund itself, pay dividends or buy back shares without borrowing.",
  },
  market_cap: {
    title: "Market cap",
    body: "The value of all the company's shares at today's price: its size as the stock market sees it.",
  },

  // The app's scores and ideas
  cheapness: {
    title: "Cheapness score",
    body: "The app's own 0 to 100 score of how cheap something is compared with its own past, not with other investments. It combines the price against its 200-day average, the drop from its 52-week high and, for companies, the P/E against its history. Higher means cheaper.",
    inApp: "It isn't a forecast that the price will rise. The deposit plan uses it to pick between a bucket's preferred instrument and its alternatives.",
  },
  price_only: {
    title: "Price-only",
    body: "This score or signal is based on the price alone, because no usable company figures such as profits are available. That's always the case for ETFs.",
  },
  score: {
    title: "Signal score",
    body: "How strong the app rates an idea, from 0 to 100, based on how clearly its conditions are met. Ideas below your minimum score in Settings don't reach your phone.",
  },
  signal: {
    title: "Signal (idea)",
    body: "A moment when an instrument meets the conditions of one of the app's detectors, such as a quality dip. It's a prompt to take a closer look, not an instruction to buy.",
  },
  detector: {
    title: "Detector",
    body: "A fixed rule the app checks every day, for example \"a sound company has dropped 20% from its 52-week high\". When the rule is met, the detector raises a signal.",
  },
  quality_dip: {
    title: "Quality dip",
    body: "A sound company or broad fund that has dropped well below its 52-week high while its long-term trend is still intact: something good, on sale.",
  },
  trend_breakout: {
    title: "Trend breakout",
    body: "The price has just climbed back above its 200-day average on unusually high volume, which can mark the start of a new uptrend.",
  },
  oversold_quality: {
    title: "Oversold quality",
    body: "A sound company whose RSI shows it has fallen unusually fast in a short time. Such sharp drops often partly recover.",
  },
  valuation_low: {
    title: "Valuation low",
    body: "The company is cheap compared with its own history: its P/E is in the lowest part of its past range. Without usable P/E data, the app judges this from the price alone.",
  },
  tax_free_milestone: {
    title: "Tax-free soon",
    body: "A lot you own will soon have been held for more than a year. In Slovakia, gains on it are then tax-free up to a yearly cap, so selling just before that date can cost you tax you'd otherwise avoid.",
  },
  allocation_drift: {
    title: "Allocation drift",
    body: "Your actual split between buckets has moved away from your target, usually because some parts grew faster than others. The deposit plan steers new money to fix it, so you don't need to sell.",
  },
  position_target_hit: {
    title: "Target reached",
    body: "A short-term (opportunity) position reached the price target you set when you bought it. A prompt to consider taking the profit.",
  },
  position_stop_hit: {
    title: "Stop level hit",
    body: "A short-term (opportunity) position fell to its stop: the price you chose in advance as the point to cut the loss before it grows.",
  },
  price_target: {
    title: "Target price",
    body: "For a short-term idea, the price at which the move would count as done and selling is worth considering.",
  },
  stop: {
    title: "Stop price",
    body: "A price set in advance below today's price. If the price falls that far, you sell to keep the loss small. On XTB you can attach it to the order as a stop loss, so it happens even when you aren't watching.",
  },
  backtest: {
    title: "Backtest",
    body: "A check of how a detector did in the past: the app finds every earlier day it would have fired on this instrument and looks at what the price did next. It uses prices only, and past results don't guarantee future ones.",
  },
  hit_rate: {
    title: "Hit rate",
    body: "Of all past signals of this kind, the share after which the price was higher 1, 3, 6 or 12 months later. 60% means higher in 6 out of 10 cases.",
  },
  avg_return: {
    title: "Average return",
    body: "The average price change over that period after past signals, counting the losing ones too.",
  },
  after_tax: {
    title: "Result after tax",
    body: "What a position of the size set in Settings would earn if sold at its target, after estimated Slovak tax. It lets you compare ideas in euros rather than percentages.",
  },

  // Portfolio
  allocation: {
    title: "Allocation",
    body: "How your long-term (core) money is split between buckets, such as world, Nasdaq-100 and tech: what you actually hold against the target you set.",
  },
  bucket: {
    title: "Bucket",
    body: "A part of your long-term portfolio, such as world or tech, with a target share and a preferred instrument to buy for it.",
  },
  allocation_target: {
    title: "Target",
    body: "The share of your core money you want in this bucket. You set it in Settings, and all targets add up to 100%.",
  },
  drift: {
    title: "Drift",
    body: "Actual share minus target share, in percentage points. +5 pp means the bucket is 5 points above target; new deposits then go to buckets below target.",
  },
  pp: {
    title: "pp (percentage points)",
    body: "The plain difference between two percentages. Going from 20% to 25% is +5 percentage points, even though it's a 25% increase.",
  },
  core: {
    title: "Core",
    body: "Your long-term money: bought in regular deposits per your target allocation and held for years. The app never suggests selling it; it rebalances only by where new deposits go.",
  },
  opportunity: {
    title: "Opportunity",
    body: "A short-term position bought on an idea, with a target price and a stop. The app watches it and tells you when to sell.",
  },
  core_or_opportunity: {
    title: "Core or opportunity",
    body: "Core is long-term money, bought by your deposit plan and held for years; the app never suggests selling it. Opportunity is a short-term buy on an idea, with a target and a stop; the app tells you when to sell it.",
  },
  opportunity_share: {
    title: "Opportunity share",
    body: "How much of your portfolio is in short-term opportunity positions. The cap is the limit you set; the app warns when you pass it, so most of your money stays in the long-term core.",
  },
  invested: {
    title: "Invested (cost)",
    body: "What you paid for the holdings you still own, including fees.",
  },
  unrealised: {
    title: "Unrealised gain or loss",
    body: "How much your holdings are up or down on paper: today's value minus what you paid. It only becomes real (realised) when you sell.",
  },
  realised: {
    title: "Realised gain or loss",
    body: "Profit or loss locked in by actually selling. Tax is calculated on this, not on paper gains.",
  },
  lot: {
    title: "Lot",
    body: "One purchase of an instrument. Buy the same ETF in March and in June and you hold two lots, each with its own price and its own tax-free date. When you sell, the oldest lot goes first (called FIFO, first in, first out).",
  },
  tax_free: {
    title: "Tax-free date",
    body: "In Slovakia, gains on shares and ETFs held for more than one year are exempt from income tax, up to a yearly cap. The app shows when each lot passes that point. Check the current rules with a tax advisor.",
  },
  short_term_exemption: {
    title: "Yearly exemption on short-term gains",
    body: "The first part of your yearly gains from lots held up to one year is tax-free in Slovakia; only the amount above it is taxed.",
  },
  long_term_cap: {
    title: "Cap on tax-free long-term gains",
    body: "Gains on lots held over a year are tax-free only up to this yearly amount; anything above it is taxed.",
  },
  tax_threshold: {
    title: "Income threshold",
    body: "Slovak income tax is charged at the lower rate up to this yearly income and at the higher rate above it. Your other taxable income counts toward it, which is why the app asks for it.",
  },
  health_levy: {
    title: "Health insurance levy",
    body: "In Slovakia, health insurance contributions can also be due on taxable investment gains. Whether it applies to you depends on your situation, so it's off unless you turn it on.",
  },
  fees: {
    title: "Fees",
    body: "Anything XTB charged for the trade, such as commission or a currency conversion fee. Fees are added to your cost, so they lower your gain and your tax.",
  },
  fx_fee: {
    title: "Currency conversion fee",
    body: "Your XTB account is in euros. When you buy or sell something quoted in another currency, such as a US stock in USD, XTB converts the money and charges a small fee for it, around 0.5% of the amount. Enter it in euros as your XTB history shows it.",
    inApp: "It's added to what you paid on a buy and taken off what you got on a sell, so your gain and tax estimate are after this cost. Funds quoted in EUR, such as Xetra ETFs, don't have it.",
  },
  position_size: {
    title: "Hypothetical position size",
    body: "A made-up amount the app uses to show what each idea would earn in euros after tax. It doesn't limit or suggest how much you should buy.",
  },
  min_order: {
    title: "Smallest order",
    body: "The smallest buy worth placing. Smaller amounts in a deposit plan are folded into a bigger order so fees and rounding don't eat them.",
  },
} as const satisfies Record<string, GlossaryEntry>

export type TermKey = keyof typeof GLOSSARY

export function isTermKey(k: string): k is TermKey {
  return Object.hasOwn(GLOSSARY, k)
}
