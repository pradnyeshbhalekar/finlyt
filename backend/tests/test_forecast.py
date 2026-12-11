"""The week ahead: everyday spending and the extras I mentioned, worked out once a week and kept."""

from __future__ import annotations

from datetime import date

from finlyt_api.services.forecast import GExtra, GForecast

from .test_plan import on, spend
from .test_plan_bigger_days import plan

# December 2026: Sundays are the 6th, 13th, 20th and 27th (the default check-in day).


class FakeForecaster:
    def __init__(self, answer: GForecast) -> None:
        self.answer = answer
        self.calls: list[dict] = []

    def __call__(self, *, system, messages):
        self.calls.append({"system": system, "messages": messages})
        return self.answer, "fake"


def test_no_forecast_until_asked_then_kept(client, me, app, monkeypatch):
    on(monkeypatch, date(2026, 12, 13))
    assert client.post("/api/plan/forecast").status_code == 422  # no plan yet
    plan(client)
    spend(client, me, "2026-12-12", "Food", 420)
    fake = FakeForecaster(
        GForecast(
            usual=900,
            usual_reason="You usually spend about ₹130 a day.",
            extras=[
                GExtra(what="Riya's party", amount=800, day="2026-12-19", said="party on saturday, 800"),
                GExtra(what="Gift", amount=None, day=None, said="need to buy a gift"),
                GExtra(what="Next month's trip", amount=5000, day="2027-01-10", said="trip in jan"),
            ],
        )
    )
    app.extensions["finlyt.forecaster"] = fake
    got = client.get("/api/plan/forecast").get_json()
    assert got["forecast"] is None and got["week_start"] == "2026-12-13" and got["has_plan"] is True

    made = client.post("/api/plan/forecast").get_json()["forecast"]
    # The trip isn't this week; the gift has no amount, so none is made up.
    assert [x["what"] for x in made["extras"]] == ["Riya's party", "Gift"]
    assert made["extras"][1]["amount_paise"] is None and made["unknown_extras"] == 1
    assert (made["usual_paise"], made["extras_paise"], made["total_paise"]) == (900_00, 800_00, 1700_00)
    # The plan from test_plan_bigger_days: ₹100 a day, so the week's limits are ₹700.
    assert made["limits_paise"] == 700_00 and made["over_paise"] == 1000_00 and made["usual_over_paise"] == 200_00
    assert (made["start"], made["end"]) == ("2026-12-13", "2026-12-19")
    system = fake.calls[0]["system"]
    assert "Sat 12 Dec: ₹420" in system and "Sun 13 Dec (2026-12-13): limit ₹100" in system

    # Kept: the next visit doesn't ask the AI again, and two days on it's still this week's.
    on(monkeypatch, date(2026, 12, 15))
    again = client.get("/api/plan/forecast").get_json()
    assert again["forecast"]["total_paise"] == 1700_00 and len(fake.calls) == 1
    # From the 3rd day on, it's for next week, which has none until it's worked out.
    on(monkeypatch, date(2026, 12, 16))
    later = client.get("/api/plan/forecast").get_json()
    assert later["forecast"] is None and later["week_start"] == "2026-12-20"
    fake.answer = GForecast(usual=600, usual_reason="", extras=[GExtra(what="Party", amount=800, day="2026-12-19", said="")])
    nxt = client.post("/api/plan/forecast").get_json()["forecast"]
    assert (nxt["start"], nxt["end"]) == ("2026-12-20", "2026-12-26")
    assert nxt["extras"] == []  # the 19th isn't in that week
    assert "Sun 20 Dec (2026-12-20): limit ₹100" in fake.calls[-1]["system"]
