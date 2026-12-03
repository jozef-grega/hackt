"""Slovak tax ESTIMATES for share/ETF sales. Not tax advice; verify current-year rules.

v1 simplifications: losses are not offset against gains, and the 15% health levy is
applied to the taxable amount when the toggle is on.
"""
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.data.fx import to_eur
from app.db import get_setting
from app.models import Trade
from app.portfolio.lots import Lot, _minor_ids, build_lots, tax_free_date


@dataclass
class TaxParams:
    rate_low: float
    threshold_eur: float
    rate_high: float
    short_term_exemption_eur: float
    long_term_cap_eur: float
    health_levy_enabled: bool
    health_levy_rate: float
    other_income_eur: float = 0.0

    @classmethod
    def from_settings(cls, session: Session) -> "TaxParams":
        def g(key: str) -> object:
            return get_setting(session, key)

        return cls(
            rate_low=float(g("tax_rate_low")),
            threshold_eur=float(g("tax_threshold_eur")),
            rate_high=float(g("tax_rate_high")),
            short_term_exemption_eur=float(g("tax_short_term_exemption_eur")),
            long_term_cap_eur=float(g("tax_long_term_exemption_cap_eur")),
            health_levy_enabled=bool(g("tax_health_levy_enabled")),
            health_levy_rate=float(g("tax_health_levy_rate")),
            other_income_eur=float(g("tax_other_income_eur")),
        )


@dataclass
class TaxEstimate:
    tax_eur: float
    exempt: bool
    reason: str


@dataclass
class WaitBenefit:
    days_to_tax_free: int
    tax_now_eur: float


@dataclass
class YearSummary:
    short_term_gains_eur: float
    long_term_gains_eur: float
    estimated_tax_eur: float


def _cents(x: float) -> float:
    return float(Decimal(repr(x)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _taxable_tax(taxable: float, base_income: float, params: TaxParams) -> float:
    """Tax on `taxable` stacked on top of `base_income` (19% up to threshold, 25% above)."""
    room = max(0.0, params.threshold_eur - base_income)
    low = min(taxable, room)
    high = taxable - low
    tax = low * params.rate_low + high * params.rate_high
    if params.health_levy_enabled:
        tax += taxable * params.health_levy_rate
    return tax


def estimate_sale_tax(
    gain_eur: float,
    buy_date: date,
    sell_date: date,
    ytd_short_term_gains_eur: float,
    other_income_eur: float,
    params: TaxParams,
    ytd_long_term_gains_eur: float = 0.0,
) -> TaxEstimate:
    """ESTIMATE the tax on one sale. Losses give 0 tax (no loss offsetting in v1)."""
    if gain_eur <= 0:
        return TaxEstimate(0.0, False, "loss: no tax due (losses are not offset against other gains in this estimate)")
    # Net-negative year-to-date totals must never enlarge an exemption.
    ytd_short_term_gains_eur = max(0.0, ytd_short_term_gains_eur)
    ytd_long_term_gains_eur = max(0.0, ytd_long_term_gains_eur)
    taxable_gain = gain_eur
    note = ""
    if sell_date >= tax_free_date(buy_date):
        room = max(0.0, params.long_term_cap_eur - ytd_long_term_gains_eur)
        if gain_eur <= room:
            return TaxEstimate(0.0, True, "held more than one year: exempt from income tax")
        taxable_gain = gain_eur - room
        note = (
            "held more than one year, but the yearly long-term exemption cap is exceeded; "
            "the excess is taxed like a short-term gain"
        )
    remaining_exemption = max(0.0, params.short_term_exemption_eur - ytd_short_term_gains_eur)
    taxable = max(0.0, taxable_gain - remaining_exemption)
    if taxable == 0:
        return TaxEstimate(0.0, True, "covered by the yearly short-term exemption")
    prior_taxable = max(0.0, ytd_short_term_gains_eur - params.short_term_exemption_eur)
    tax = _taxable_tax(taxable, other_income_eur + prior_taxable, params)
    reason = note or "held one year or less: taxable after the yearly short-term exemption"
    return TaxEstimate(_cents(tax), False, reason)


def wait_benefit(lot: Lot, price_now_eur: float, today: date, params: TaxParams) -> WaitBenefit:
    """Tax if the lot were sold today (assumes no other gains this year, no other income)."""
    gain = lot.qty_open * (price_now_eur - lot.cost_per_unit_eur)
    est = estimate_sale_tax(gain, lot.buy_date, today, 0.0, 0.0, params)
    return WaitBenefit(max(0, (tax_free_date(lot.buy_date) - today).days), est.tax_eur)


def year_summary(session: Session, year: int) -> YearSummary:
    """ESTIMATED realised gains and tax for a calendar year."""
    params = TaxParams.from_settings(session)
    trades = list(session.scalars(select(Trade)))
    _, gains = build_lots(
        trades, lambda amount, currency, on: to_eur(session, amount, currency, on), _minor_ids(session)
    )
    short = long = 0.0
    for g in gains:
        if g.sell_date.year != year:
            continue
        if g.sell_date >= tax_free_date(g.buy_date):
            long += g.gain_eur
        else:
            short += g.gain_eur
    tax = estimate_sale_tax(
        short, date(year, 1, 1), date(year, 12, 31), 0.0, params.other_income_eur, params
    ).tax_eur
    return YearSummary(short, long, tax)
