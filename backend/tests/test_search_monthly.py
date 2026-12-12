"""History search, and monthly things kept off the day limits."""

from __future__ import annotations

from datetime import date

from finlyt_api.services.search import parse

from .test_expenses import lunch
from .test_plan import on, spend
from .test_plan_bigger_days import plan


def test_parse_reads_amounts_days_and_words():
    today = date(2026, 12, 12)
    q = parse("food 120 12 dec", today)
    assert q.amounts == [12000] and q.words == ["food"] and q.days == [(date(2026, 12, 12), date(2026, 12, 12))]
    assert parse("december", today).days == [(date(2026, 12, 1), date(2026, 12, 12))]
    assert parse("jan", today).days == [(date(2026, 1, 1), date(2026, 1, 31))]  # last January, not next
    assert parse("yesterday ₹40", today).days == [(date(2026, 12, 11), date(2026, 12, 11))]
    assert parse("yesterday ₹40", today).amounts == [4000]
    assert parse("monday rahul", today).weekday == 0
    assert parse("5/12", today).days == [(date(2026, 12, 5), date(2026, 12, 5))]


def test_search_finds_by_name_amount_person_and_day(client, me):
    client.post("/api/expenses", json=lunch(me))  # 4 Nov, ₹450, Rahul owes ₹200, Food
    spend(client, me, "2026-12-05", "Entertainment", 119, "Spotify premium")
    find = lambda q: client.get("/api/activity/search", query_string={"q": q}).get_json()  # noqa: E731
    assert [i["expense"]["description"] for i in find("spotify")["items"]] == ["Spotify premium"]
    assert len(find("rahul")["items"]) == 1  # by who owes
    assert len(find("450")["items"]) == 1 and len(find("200")["items"]) == 1  # total, and the due
    assert len(find("food nov")["items"]) == 1 and find("food dec")["items"] == []
    assert len(find("kotak")["items"]) == 2  # by account
    assert find("119 dec")["total_paise"] == 11900
    assert find("")["items"] == []


def test_monthly_things_stay_off_the_day_limit(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 10))
    plan(client)  # ₹10,000 budget, ₹100 a day
    before = client.get("/api/plan").get_json()
    added = client.post("/api/monthly", json={"name": "Spotify Premium", "amount_paise": 119_00})
    assert added.status_code == 201, added.get_json()
    thing = added.get_json()["items"][0]
    assert thing["words"] == ["spotify"] and thing["left_paise"] == 119_00
    st = client.get("/api/plan").get_json()
    # Set aside from the budget first.
    assert st["monthly_left_paise"] == 119_00 and st["planned_left_paise"] == before["planned_left_paise"] + 119_00
    # Paying it isn't spending against today.
    spend(client, me, "2026-12-10", "Entertainment", 119, "spotify")
    st = client.get("/api/plan").get_json()
    assert st["today_spent_paise"] == 0 and st["monthly_left_paise"] == 0
    assert client.get("/api/monthly").get_json()["items"][0]["paid_paise"] == 119_00
    # Turned off, it counts against the day again.
    client.patch(f"/api/monthly/{thing['id']}", json={"on": False})
    assert client.get("/api/plan").get_json()["today_spent_paise"] == 119_00


def test_repeats_are_asked_about_once(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 10))
    spend(client, me, "2026-10-07", "Bills", 299, "Recharge")
    spend(client, me, "2026-11-07", "Bills", 299, "Recharge")
    spend(client, me, "2026-12-07", "Bills", 299, "Recharge")
    spend(client, me, "2026-12-08", "Food", 40, "Chai")
    spend(client, me, "2026-12-09", "Food", 40, "Chai")
    ask = client.get("/api/monthly").get_json()["ask"]
    assert ask["name"] == "Recharge" and ask["amount_paise"] == 299_00 and ask["day"] == 7
    # "No": not asked again.
    no = client.post("/api/monthly/answer", json={**{k: ask[k] for k in ("name", "amount_paise", "words", "category_id", "day")}, "yes": False})
    assert no.status_code == 200 and no.get_json()["ask"] is None and no.get_json()["items"] == []
    # Added by hand later, the declined one becomes it.
    client.post("/api/monthly", json={"name": "Recharge", "amount_paise": 299_00})
    assert [i["name"] for i in client.get("/api/monthly").get_json()["items"]] == ["Recharge"]
