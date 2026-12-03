from dataclasses import dataclass, field
from datetime import date

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.analytics.cheapness import cheapness_score
from app.data.fundamentals import pe_history
from app.data.prices import is_stale
from app.db import get_setting
from app.models import Bucket, BucketMember, FundamentalSnapshot, Instrument, PriceDaily
from app.portfolio.lots import holdings


@dataclass
class Candidate:
    instrument_id: int
    symbol: str
    cheapness: float | None = None


@dataclass
class BucketState:
    key: str
    target_pct: float
    core_value_eur: float
    preferred: Candidate
    alternatives: list[Candidate] = field(default_factory=list)
    name: str = ""


@dataclass
class PlanLine:
    bucket_key: str
    instrument_id: int
    symbol: str
    amount_eur: float
    reason: str


@dataclass
class DepositPlan:
    lines: list[PlanLine]
    as_of: date
    notes: list[str]


def _pick(b: BucketState, alt_margin: float) -> tuple[Candidate, str]:
    pref = b.preferred
    best = None
    for alt in b.alternatives:
        if alt.cheapness is not None and (best is None or alt.cheapness > best.cheapness):
            best = alt
    if best is not None and pref.cheapness is not None and best.cheapness >= pref.cheapness + alt_margin:
        return best, (f"{best.symbol} chosen over {pref.symbol} "
                      f"(cheaper vs its history: {best.cheapness:.0f} vs {pref.cheapness:.0f})")
    return pref, f"preferred {pref.symbol}"


def plan_deposit(
    amount_eur: float, buckets: list[BucketState], min_order_eur: float, alt_margin: float
) -> list[PlanLine]:
    return _plan(amount_eur, buckets, min_order_eur, alt_margin)[0]


def _plan(
    amount_eur: float, buckets: list[BucketState], min_order_eur: float, alt_margin: float
) -> tuple[list[PlanLine], list[str]]:
    """Returns the lines plus one note per bucket that got nothing, saying why."""
    if amount_eur <= 0:
        raise ValueError("deposit amount must be positive")
    if not buckets:
        return [], []
    label_of = {b.key: b.name or b.key for b in buckets}
    why_none: dict[str, str] = {}
    merged_into: dict[str, str] = {}
    total_pct = sum(b.target_pct for b in buckets)
    if total_pct <= 0:
        raise ValueError("bucket targets must sum to more than zero")
    target = {b.key: b.target_pct / total_pct for b in buckets}
    total = sum(b.core_value_eur for b in buckets) + amount_eur
    gap = {b.key: max(0.0, target[b.key] * total - b.core_value_eur) for b in buckets}
    gap_sum = sum(gap.values())
    if gap_sum >= amount_eur:
        alloc = {k: amount_eur * g / gap_sum for k, g in gap.items()}
    else:
        alloc = {k: gap[k] + (amount_eur - gap_sum) * target[k] for k in gap}

    if amount_eur < min_order_eur:
        winner = max(gap, key=lambda k: (gap[k], target[k]))
        alloc = {winner: amount_eur}
        for k in gap:
            if k != winner:
                why_none[k] = (f"deposit below the EUR {min_order_eur:g} minimum order, "
                               f"all of it went to {label_of[winner]}")
    else:
        for k, v in alloc.items():
            if v <= 0:
                why_none[k] = "already at or above target"
        alloc = {k: v for k, v in alloc.items() if v > 0}
        while len(alloc) > 1:
            small = [k for k, v in alloc.items() if v < min_order_eur]
            if not small:
                break
            k = min(small, key=lambda x: alloc[x])
            largest = max((x for x in alloc if x != k), key=lambda x: alloc[x])
            alloc[largest] += alloc.pop(k)
            merged_into[k] = largest

    for k, into in merged_into.items():
        while into not in alloc:
            into = merged_into[into]
        why_none[k] = f"below the EUR {min_order_eur:g} minimum order, merged into {label_of[into]}"

    amounts = {k: round(v, 2) for k, v in alloc.items()}
    largest = max(amounts, key=lambda k: amounts[k])
    amounts[largest] = round(amounts[largest] + (round(amount_eur, 2) - sum(amounts.values())), 2)

    lines = []
    for b in buckets:
        if b.key not in amounts:
            continue
        cand, why = _pick(b, alt_margin)
        label = b.name or b.key
        under_pp = gap[b.key] / total * 100
        head = (f"{label} is {under_pp:.1f} pp under target" if under_pp > 0.05
                else f"{label} is at or above target; split by target weight")
        lines.append(PlanLine(b.key, cand.instrument_id, cand.symbol, amounts[b.key], f"{head}; {why}"))
    notes = [f"{label_of[b.key]}: nothing allocated this time ({why_none[b.key]})"
             for b in buckets if b.key in why_none]
    return lines, notes


def _cheapness(session: Session, inst_id: int) -> tuple[float | None, date | None]:
    rows = session.execute(
        select(PriceDaily.date, PriceDaily.adj_close, PriceDaily.close)
        .where(PriceDaily.instrument_id == inst_id).order_by(PriceDaily.date)
    ).all()
    if not rows:
        return None, None
    series = pd.Series([r.adj_close if r.adj_close is not None else r.close for r in rows],
                       index=pd.to_datetime([r.date for r in rows]), dtype=float)
    snap = session.scalars(
        select(FundamentalSnapshot).where(FundamentalSnapshot.instrument_id == inst_id)
        .order_by(FundamentalSnapshot.as_of.desc()).limit(1)
    ).first()
    pe_now = (snap.metrics or {}).get("pe_ttm") if snap else None
    return cheapness_score(series, pe_history(session, inst_id), pe_now).score, rows[-1].date


def core_value_by_bucket(
    session: Session, as_of: date
) -> tuple[list[Bucket], dict[int, set[int]], dict[int, float], list[str]]:
    """Buckets, their member instrument ids, and the EUR value of core-tagged lots per bucket id."""
    notes: list[str] = []
    all_buckets = list(session.scalars(select(Bucket).order_by(Bucket.id)))
    members: dict[int, set[int]] = {b.id: set() for b in all_buckets}
    for m in session.scalars(select(BucketMember)):
        members.setdefault(m.bucket_id, set()).add(m.instrument_id)
    for b in all_buckets:
        if b.preferred_instrument_id is not None:
            members[b.id].add(b.preferred_instrument_id)

    core_value = {b.id: 0.0 for b in all_buckets}
    for h in holdings(session, as_of):
        if h.bucket_tag == "opportunity":
            continue
        owners = [b for b in all_buckets if h.instrument.id in members[b.id]]
        if h.value_eur is None:
            if h.notes:  # e.g. missing FX rate
                notes.append(f"{h.instrument.symbol}: {h.notes[0]}; its value was ignored")
            else:
                notes.append(f"no recent price for {h.instrument.symbol}; its value was ignored")
            continue
        if h.bucket_tag == "core":
            value = h.value_eur
        else:
            total_qty = sum(lot.qty_open for lot in h.lots)
            core_qty = sum(lot.qty_open for lot in h.lots if lot.bucket_tag == "core")
            value = h.value_eur * core_qty / total_qty if total_qty else 0.0
        if not owners:
            notes.append(f"{h.instrument.symbol} is in no bucket; ignored")
            continue
        core_value[owners[0].id] += value
    return all_buckets, members, core_value, notes


def plan_deposit_for(session: Session, amount_eur: float) -> DepositPlan:
    if amount_eur <= 0:
        raise ValueError("deposit amount must be positive")
    notes: list[str] = []
    newest: date | None = None
    all_buckets, members, core_value, value_notes = core_value_by_bucket(session, date.today())
    notes.extend(value_notes)

    states: list[BucketState] = []
    last_price: dict[int, date | None] = {}
    for b in all_buckets:
        cands: list[Candidate] = []
        for iid in sorted(members[b.id]):
            inst = session.get(Instrument, iid)
            if inst is None or not inst.xtb_available or (inst.type == "etf" and not inst.ucits):
                continue
            score, last = _cheapness(session, iid)
            last_price[iid] = last
            if last is not None and (newest is None or last > newest):
                newest = last
            cands.append(Candidate(iid, inst.symbol, score))
        if not cands:
            notes.append(f"{b.name} has no instrument available at XTB; skipped")
            continue
        pref = next((c for c in cands if c.instrument_id == b.preferred_instrument_id), None)
        if pref is None:
            pref = cands[0]
            notes.append(f"{b.name}: preferred instrument unavailable; using {pref.symbol}")
        states.append(BucketState(b.key, b.target_pct, core_value[b.id], pref,
                                  [c for c in cands if c is not pref], b.name))

    min_order = float(get_setting(session, "min_order_eur"))
    margin = float(get_setting(session, "deposit_cheapness_margin"))
    lines, why = _plan(amount_eur, states, min_order, margin)
    notes.extend(why)
    today = date.today()
    for line in lines:
        last = last_price.get(line.instrument_id)
        if is_stale(last, today):
            seen = f"last price {last.isoformat()}" if last else "no price data yet"
            notes.append(f"{line.symbol}: price data is stale ({seen}); check the price on XTB before buying")
    return DepositPlan(lines, newest or date.today(), notes)
