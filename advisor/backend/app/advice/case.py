"""The case for and against an instrument, in plain words: what it is, what speaks for it, what to keep in mind.

Built only from stored data (prices, fundamentals, the plan, open ideas). It describes; it doesn't promise.
"""
import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.advice.orders import BUY_DETECTORS
from app.analytics.indicators import max_drawdown
from app.api.routes_settings import effective_settings
from app.models import Bucket, BucketMember, Instrument, SignalEvent
from app.notify.policy import DETECTOR_LABELS

BROAD_THEMES = {"world", "us-large-cap", "nasdaq100", "eurozone", "emerging-markets", "world-small-cap"}

# What owning it means, by theme: funds first, then the sectors single stocks sit in.
FUND_WHAT = {
    "world": "One fund that owns thousands of companies across the world's developed markets. If one company or "
             "country does badly, the rest carry on: the simplest base for a 10-year plan.",
    "us-large-cap": "The 500 largest US companies in one fund. The US market has grown well over the long run, "
                    "but it is one country.",
    "nasdaq100": "The 100 largest companies on the Nasdaq exchange, mostly technology. It has grown faster than the "
                 "wider market, with bigger swings both ways.",
    "eurozone": "The large companies of the euro area, in your own currency.",
    "emerging-markets": "Companies in growing economies such as China, India, Taiwan and Brazil. More growth "
                        "potential, more political and currency risk.",
    "world-small-cap": "Thousands of smaller companies worldwide. Over long periods they have sometimes beaten big "
                       "ones, with rougher years along the way.",
    "tech": "Technology companies only. It rises and falls with one sector.",
    "semiconductors": "Chip makers only. Chips are in everything from phones to AI servers, and the sector swings "
                      "hard with demand cycles.",
    "ai": "Companies betting on artificial intelligence. A young theme: big growth hopes, big swings.",
    "ai-robotics": "Companies in robotics and AI. A theme fund: big growth hopes, big swings.",
    "cybersecurity": "Companies that protect computers and networks, a need that keeps growing.",
    "software": "Software companies only.",
    "mega-tech": "The largest technology companies only.",
}
STOCK_WHAT = {
    "semiconductors": "A chip company. Chips power phones, cars and AI servers, and demand comes in waves.",
    "software": "A software company. Software often earns high margins and recurring subscription income.",
    "mega-tech": "One of the world's largest technology companies.",
    "cybersecurity": "A cybersecurity company: it protects computers and networks, a need that keeps growing.",
    "ai": "A company at the centre of artificial intelligence.",
}

MIN_YEARS = 3  # a yearly average from less than this says more about luck than the instrument


def _pct(v: float, signed: bool = False) -> str:
    s = f"{v:+.0f}" if signed else f"{v:.0f}"
    return s.replace("-", "−") + " %"


def _num(v) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not pd.isna(v) else None


def _history(prices: pd.Series, out_for: list[str], out_against: list[str]) -> None:
    s = prices.dropna()
    if len(s) < 2:
        return
    s = s[s.index >= s.index[-1] - pd.DateOffset(years=10)]
    years = (s.index[-1] - s.index[0]).days / 365.25
    if years < MIN_YEARS:
        out_against.append(f"Only {years:.1f} years of price history here, too short to judge how it does over time.")
        return
    yearly = ((s.iloc[-1] / s.iloc[0]) ** (1 / years) - 1) * 100
    span = f"{years:.0f} years" if years >= 9.5 else f"{years:.1f} years"
    if yearly >= 6:
        out_for.append(f"Over the last {span} it grew about {_pct(yearly)} a year on average, dividends included.")
    elif yearly >= 0:
        out_against.append(f"Over the last {span} it grew only about {_pct(yearly)} a year on average.")
    else:
        out_against.append(f"Over the last {span} it lost about {_pct(-yearly)} a year on average.")
    worst = max_drawdown(s)
    if worst is not None and worst >= 15:
        out_against.append(f"Its worst fall in that time was {_pct(-worst)}. You need to be able to hold through "
                           "drops like that without selling.")


def _plan_role(session: Session, inst: Instrument) -> str | None:
    bucket = session.scalars(select(Bucket).where(Bucket.preferred_instrument_id == inst.id)).first()
    if bucket is not None:
        return f"It's in your plan: the {bucket.name} part, {bucket.target_pct:g} % of each deposit."
    alt = session.scalars(select(Bucket).join(BucketMember, BucketMember.bucket_id == Bucket.id)
                          .where(BucketMember.instrument_id == inst.id)).first()
    if alt is not None:
        return f"It's an alternative for the {alt.name} part of your plan."
    return None


def _best_idea(session: Session, inst: Instrument) -> SignalEvent | None:
    return session.scalars(
        select(SignalEvent).where(SignalEvent.instrument_id == inst.id, SignalEvent.status.in_(("new", "seen")),
                                  SignalEvent.detector.in_(BUY_DETECTORS))
        .order_by(SignalEvent.score.desc(), SignalEvent.date.desc())).first()


def investment_case(session: Session, inst: Instrument, prices: pd.Series, fundamentals: dict,
                    cheapness: float | None) -> dict:
    """{"headline", "what", "for": [...], "against": [...]} for the instrument page."""
    settings = effective_settings(session)
    pro: list[str] = []
    con: list[str] = []
    fund = inst.type == "etf"
    broad = fund and inst.theme in BROAD_THEMES

    what = (FUND_WHAT.get(inst.theme or "") if fund else STOCK_WHAT.get(inst.theme or "")) or (
        "An exchange-traded fund: one purchase buys a whole basket of shares." if fund else "Shares of one company.")

    plan = _plan_role(session, inst)
    if plan:
        pro.append(plan)

    idea = _best_idea(session, inst)
    min_score = float(settings["notify_min_score"])
    strong_idea = idea is not None and idea.score >= min_score
    if idea is not None:
        label = DETECTOR_LABELS.get(idea.detector, idea.detector).lower()
        reasons = (idea.payload or {}).get("reasons") or []
        line = f"There's an open short-term idea: {label}, score {idea.score:.0f} of 100."
        if reasons and isinstance(reasons[0], str):
            line += f" {reasons[0]}"
        (pro if strong_idea else con).append(line if strong_idea else
                                             f"An open idea ({label}) scores only {idea.score:.0f} of 100, below "
                                             f"your {min_score:.0f} bar for a strong one.")

    _history(prices, pro, con)

    if fund:
        ter = _num(inst.ter)
        if ter is not None:
            if ter <= 0.25:
                pro.append(f"Cheap to hold: it costs {ter:.2f} % a year (about {ter * 10:.0f} € per 1 000 €), "
                           "taken from the fund's price.")
            elif ter >= 0.5:
                con.append(f"Costs {ter:.2f} % a year (about {ter * 10:.0f} € per 1 000 €). Over 10 years that adds "
                           "up; broad funds cost 0.1–0.25 %.")
        if inst.accumulating:
            pro.append("Reinvests dividends for you, so your money compounds without you doing anything.")
        if not broad:
            con.append("A theme fund: it bets on one area. Keep it a smaller part next to a broad fund.")
    else:
        f = fundamentals or {}
        growth, margin = _num(f.get("revenue_growth_yoy")), _num(f.get("operating_margin"))
        fcf, pe = _num(f.get("free_cash_flow")), _num(f.get("pe_ttm"))
        if growth is not None:
            if growth >= 0.10:
                pro.append(f"Growing fast: sales rose {_pct(growth * 100)} in the last year.")
            elif growth < 0:
                con.append(f"Sales shrank {_pct(-growth * 100)} in the last year.")
        if margin is not None:
            if margin >= 0.20:
                pro.append(f"Very profitable: it keeps about {margin * 100:.0f} cents of every euro of sales as "
                           "operating profit.")
            elif margin < 0:
                con.append("It loses money on its everyday business right now.")
        if fcf is not None:
            (pro if fcf > 0 else con).append(
                "It brings in more cash than it spends." if fcf > 0 else "It spends more cash than it brings in.")
        if pe is not None and pe > 0:
            if pe >= 40:
                con.append(f"Expensive on profits: you pay about {pe:.0f} times a year's profit, so a lot of future "
                           "growth is already in the price.")
            elif pe <= 15:
                pro.append(f"Cheap on profits: you pay about {pe:.0f} times a year's profit.")
        elif not f:
            con.append("No company figures stored yet, so this is judged on price alone.")
        con.append("One company: if it stumbles, your money falls with it. Keep single stocks a small part of your "
                   "portfolio.")

    if cheapness is not None:
        if cheapness >= 60:
            pro.append(f"Cheaper than usual against its own history right now (cheapness {cheapness:.0f} of 100).")
        elif cheapness <= 30:
            con.append(f"Pricier than usual against its own history right now (cheapness {cheapness:.0f} of 100). "
                       "Buying in parts over several months softens that.")

    if inst.currency != "EUR":
        cur = "GBP" if inst.currency == "GBp" else inst.currency
        con.append(f"Priced in {cur}: XTB charges a currency conversion fee, and the euro rate moves your result.")

    # The one-line verdict, most decisive reason first.
    if fund and not inst.ucits:
        headline = "You can't buy this one: it isn't a UCITS fund, and EU rules keep those from retail investors."
    elif not inst.xtb_available:
        headline = "Not marked as available on your XTB account yet, so the app doesn't suggest it."
    elif plan and plan.startswith("It's in your plan:"):
        headline = "A long-term holding: part of your plan, bought a little with every deposit and held for years."
    elif strong_idea:
        headline = "A short-term opportunity right now, worth a look. Its idea has the order to place."
    elif broad:
        headline = "Suitable as a long-term holding: a broad, low-effort way to own a large part of the market."
    elif fund:
        headline = "A possible smaller long-term addition next to a broad fund, not a base on its own."
    else:
        headline = "Nothing calls for buying it right now. Watch it for a dip or a good-quality idea."

    return {"headline": headline, "what": what, "for": pro, "against": con,
            "idea_id": idea.id if strong_idea else None}
