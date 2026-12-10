"""Bigger days are mine to say: asked once when a day goes over, or chosen ahead in the weeks view."""

from __future__ import annotations

from datetime import date

from .test_plan import on, spend
from .test_plan_bigger_days import plan

# December 2026: the 6th, 13th, 20th and 27th are Sundays, the default check-in day.


def test_going_over_asks_and_never_decides(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 10))
    plan(client)
    assert client.get("/api/plan").get_json()["big_day_ask"] is None

    spend(client, me, "2026-12-10", "Food", 300)
    st = client.get("/api/plan").get_json()
    # Still a usual day, over its limit, until I answer.
    assert (st["today_limit_paise"], st["today_is_big_day"], st["today_left_paise"]) == (100_00, False, -200_00)
    assert st["big_days_left"] == 2
    assert st["big_day_ask"] == {
        "day": "2026-12-10",
        "spent_paise": 300_00,
        "limit_paise": 100_00,
        "big_limit_paise": 350_00,
        "big_days_per_week": 2,
        "big_days_taken": 0,
    }


def test_yes_raises_todays_limit(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 10))
    plan(client)
    spend(client, me, "2026-12-10", "Food", 300)
    resp = client.put("/api/plan/days/2026-12-10", json={"big": True})
    assert resp.status_code == 200, resp.get_json()
    st = resp.get_json()["status"]
    assert (st["today_limit_paise"], st["today_is_big_day"], st["today_left_paise"]) == (350_00, True, 50_00)
    assert st["big_days_left"] == 1
    assert st["big_day_ask"] is None

    # The next day: the bigger day left 50 under.
    on(monkeypatch, date(2026, 12, 11))
    assert client.get("/api/plan").get_json()["buffer_paise"] == 50_00


def test_no_keeps_the_day_over_and_is_not_asked_again(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 10))
    plan(client)
    spend(client, me, "2026-12-10", "Food", 300)
    st = client.put("/api/plan/days/2026-12-10", json={"big": False}).get_json()["status"]
    assert (st["today_limit_paise"], st["today_is_big_day"], st["today_left_paise"]) == (100_00, False, -200_00)
    assert st["big_days_left"] == 2
    assert st["big_day_ask"] is None

    spend(client, me, "2026-12-10", "Food", 100)
    assert client.get("/api/plan").get_json()["big_day_ask"] is None

    on(monkeypatch, date(2026, 12, 11))
    assert client.get("/api/plan").get_json()["buffer_paise"] == -300_00
    # I can still change my mind about yesterday.
    st = client.put("/api/plan/days/2026-12-10", json={"big": True}).get_json()["status"]
    assert st["buffer_paise"] == -50_00


def test_an_unanswered_day_stays_over(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 10))
    plan(client)
    spend(client, me, "2026-12-10", "Food", 300)
    on(monkeypatch, date(2026, 12, 11))
    st = client.get("/api/plan").get_json()
    assert st["buffer_paise"] == -200_00
    assert st["big_day_ask"] is None  # only today is asked about on Home
    week = client.get("/api/plan/weeks").get_json()["weeks"][0]
    thursday = week["days"][4]
    assert (thursday["day"], thursday["ask"], thursday["big"], thursday["spent_paise"]) == ("2026-12-10", True, False, 300_00)


def test_a_plan_with_one_limit_asks_how_much(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 10))
    plan(client, big_day_limit_paise=None, big_days_per_week=0)
    spend(client, me, "2026-12-10", "Food", 300)
    ask = client.get("/api/plan").get_json()["big_day_ask"]
    assert (ask["big_limit_paise"], ask["big_days_per_week"]) == (None, 0)

    resp = client.put("/api/plan/days/2026-12-10", json={"big": True})
    assert (resp.status_code, resp.get_json()["error"]["code"]) == (422, "needs_limit")
    resp = client.put("/api/plan/days/2026-12-10", json={"big": True, "limit_paise": 80_00})
    assert (resp.status_code, resp.get_json()["error"]["code"]) == (422, "not_bigger")

    st = client.put("/api/plan/days/2026-12-10", json={"big": True, "limit_paise": 400_00}).get_json()["status"]
    assert (st["today_limit_paise"], st["today_is_big_day"], st["today_left_paise"]) == (400_00, True, 100_00)


def test_weeks_ahead_with_days_i_choose(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 10))  # Thursday
    plan(client)
    spend(client, me, "2026-12-10", "Food", 60)
    data = client.get("/api/plan/weeks").get_json()
    assert len(data["weeks"]) == 8
    first = data["weeks"][0]
    assert (first["start"], first["end"]) == ("2026-12-06", "2026-12-12")
    assert [d["when"] for d in first["days"]] == ["past"] * 4 + ["today", "future", "future"]
    # Before the plan started (it starts today) there's no limit, and nothing to change.
    assert first["days"][0]["limit_paise"] is None and first["days"][0]["editable"] is False
    assert (first["days"][4]["limit_paise"], first["days"][4]["spent_paise"]) == (100_00, 60_00)
    assert (first["days"][4]["total_spent_paise"], first["total_spent_paise"]) == (60_00, 60_00)
    assert first["days"][5]["spent_paise"] is None
    # Three days with limits, none chosen: the plan's two bigger days could still be used.
    assert (first["big_days"], first["big_days_not_chosen"]) == (0, 2)
    assert (first["limit_total_paise"], first["up_to_paise"]) == (300_00, 800_00)
    spare = data["fit"]["spare_paise"]

    # Saturday is a bigger day; so is the Wednesday after, with its own limit.
    data = client.put("/api/plan/days/2026-12-12", json={"big": True}).get_json()
    saturday = data["weeks"][0]["days"][6]
    assert (saturday["big"], saturday["limit_paise"], saturday["own_limit"]) == (True, 350_00, False)
    assert (data["weeks"][0]["big_days"], data["weeks"][0]["big_days_not_chosen"]) == (1, 1)
    assert data["status"]["big_days_left"] == 1
    assert data["fit"]["spare_paise"] == spare  # one of the plan's two: nothing new

    data = client.put("/api/plan/days/2026-12-16", json={"big": True, "limit_paise": 900_00}).get_json()
    wednesday = data["weeks"][1]["days"][3]
    assert (wednesday["big"], wednesday["limit_paise"], wednesday["own_limit"]) == (True, 900_00, True)
    # 900 where the plan counted 350.
    assert data["fit"]["chosen_extra_paise"] == 550_00
    assert data["fit"]["spare_paise"] == spare - 550_00

    # A third bigger day in a week of two costs its difference.
    client.put("/api/plan/days/2026-12-14", json={"big": True})
    data = client.put("/api/plan/days/2026-12-15", json={"big": True}).get_json()
    assert data["weeks"][1]["big_days"] == 3
    assert data["fit"]["chosen_extra_paise"] == 550_00 + 250_00

    # Taking a day back that's still to come just clears it.
    data = client.put("/api/plan/days/2026-12-15", json={"big": False}).get_json()
    tuesday = data["weeks"][1]["days"][2]
    assert (tuesday["big"], tuesday["said_no"]) == (False, False)
    assert data["fit"]["chosen_extra_paise"] == 550_00

    # The chosen day holds when it comes.
    spend(client, me, "2026-12-12", "Food", 320)
    on(monkeypatch, date(2026, 12, 12))
    st = client.get("/api/plan").get_json()
    assert (st["today_limit_paise"], st["today_is_big_day"], st["today_left_paise"]) == (350_00, True, 30_00)
    assert st["big_day_ask"] is None


def test_days_out_of_reach(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 10))
    assert client.put("/api/plan/days/2026-12-12", json={"big": True}).get_json()["error"]["code"] == "no_plan"
    plan(client)
    assert client.put("/api/plan/days/2026-11-20", json={"big": True}).get_json()["error"]["code"] == "bad_day"
    assert client.put("/api/plan/days/2027-03-01", json={"big": True}).get_json()["error"]["code"] == "bad_day"
    assert client.put("/api/plan/days/someday", json={"big": True}).status_code == 422
    # Before the limits began.
    assert client.put("/api/plan/days/2026-12-08", json={"big": True}).get_json()["error"]["code"] == "no_plan"
