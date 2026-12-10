"""Salary months: a month starts on the day my salary came in, when I log that."""

from __future__ import annotations

from datetime import date

from finlyt_api.services import periods

from .test_plan import spend

MODULES = ("routes.salary", "routes.plan", "routes.stats", "routes.log", "services.reports", "routes.saving")


def on(monkeypatch, day: date) -> None:
    for module in MODULES:
        monkeypatch.setattr(f"finlyt_api.{module}.today_ist", lambda: day)


def came_in(client, day: str):
    return client.put("/api/salary-month", json={"day": day})


def test_which_month_a_salary_day_pays_for():
    assert periods.month_for(date(2026, 11, 30)) == date(2026, 12, 1)
    assert periods.month_for(date(2026, 11, 29)) == date(2026, 12, 1)
    assert periods.month_for(date(2026, 12, 2)) == date(2026, 12, 1)  # a late salary
    assert periods.month_for(date(2026, 12, 31)) == date(2027, 1, 1)


def test_without_a_salary_day_months_are_calendar_months(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 30))
    sm = client.get("/api/salary-month").get_json()
    assert sm["on"] is False and sm["ask"] is None and sm["pay_days"] == []
    assert sm["current"] == {"month": "2026-12", "label": "December", "start": "2026-12-01", "end": "2026-12-31", "salary": False}
    st = client.get("/api/plan").get_json()
    assert st["period"]["start"] == "2026-12-01" and st["days_left"] == 2


def test_spending_on_the_salary_day_counts_in_the_new_month(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 5))
    spend(client, me, "2026-11-29", "Food", 90, "Before the salary")
    spend(client, me, "2026-11-30", "Shopping", 2010, "Earbuds")
    spend(client, me, "2026-12-02", "Food", 110, "Fried rice")
    assert client.get("/api/plan").get_json()["spent_month_paise"] == 110_00
    assert client.get("/api/stats").get_json()["spend_paise"] == 110_00

    resp = came_in(client, "2026-11-30")
    assert resp.status_code == 200, resp.get_json()
    sm = resp.get_json()
    assert sm["on"] is True
    assert sm["current"] == {"month": "2026-12", "label": "December", "start": "2026-11-30", "end": "2026-12-31", "salary": True}
    assert sm["pay_days"][0]["day"] == "2026-11-30"

    st = client.get("/api/plan").get_json()
    assert st["month"] == "2026-12-01"
    assert st["spent_month_paise"] == 2120_00
    assert st["days_left"] == 27
    stats = client.get("/api/stats").get_json()
    assert stats["from"] == "2026-11-30" and stats["spend_paise"] == 2120_00

    december = client.get("/api/reports/month").get_json()
    assert december["month"] == "2026-12" and december["label"] == "December 2026"
    assert december["first_day"] == "2026-11-30" and december["spent_paise"] == 2120_00
    assert december["days_in_month"] == 32 and december["by_day"][0]["day"] == "2026-11-30"
    assert december["last_month"]["total_paise"] == 90_00
    november = client.get("/api/reports/month?month=2026-11").get_json()
    assert november["spent_paise"] == 90_00 and november["by_day"][-1]["day"] == "2026-11-29"


def test_the_new_month_starts_the_evening_the_salary_comes(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 30))
    came_in(client, "2026-11-30")
    spend(client, me, "2026-11-30", "Shopping", 500, "Facewash")
    assert client.put("/api/plan/budget", json={"monthly_budget_paise": 20000_00}).status_code == 200
    st = client.get("/api/plan").get_json()
    assert st["month"] == "2026-12-01" and st["budget_paise"] == 20000_00
    assert st["spent_month_paise"] == 500_00 and st["days_left"] == 32
    # Something set aside for the salary day itself is in December.
    resp = client.post("/api/plan/items", json={"description": "Gift", "amount_paise": 2000_00, "due_on": "2026-11-30"})
    assert resp.status_code == 201, resp.get_json()
    assert client.get("/api/reports/month").get_json()["month"] == "2026-12"
    assert client.get("/api/reports/month?month=2026-12").status_code == 200
    assert client.get("/api/reports/month?month=2027-01").status_code == 422

    # The budget is December's, on any later day of it.
    on(monkeypatch, date(2026, 12, 10))
    assert client.get("/api/plan").get_json()["budget_paise"] == 20000_00


def test_the_next_salary_ends_the_month_and_a_late_one_waits(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 30))
    came_in(client, "2026-11-30")
    assert client.get("/api/salary-month").get_json()["current"]["end"] == "2026-12-31"
    came_in(client, "2026-12-30")
    sm = client.get("/api/salary-month").get_json()
    assert sm["current"]["month"] == "2027-01" and sm["current"]["start"] == "2026-12-30"
    assert [p["end"] for p in sm["pay_days"]] == ["2027-01-31", "2026-12-29"]

    # February's comes late, on the 2nd: the 1st still belongs to January.
    on(monkeypatch, date(2027, 2, 1))
    assert client.get("/api/salary-month").get_json()["current"]["month"] == "2027-02"  # nothing logged yet
    on(monkeypatch, date(2027, 2, 2))
    came_in(client, "2027-02-02")
    sm = client.get("/api/salary-month").get_json()
    assert sm["current"]["start"] == "2027-02-02"
    on(monkeypatch, date(2027, 2, 2))
    spend(client, me, "2027-02-01", "Food", 70, "Momos")
    january = client.get("/api/reports/month?month=2027-01").get_json()
    assert january["by_day"][-1]["day"] == "2027-02-01" and january["spent_paise"] == 70_00


def test_asks_about_the_salary_around_the_turn_of_the_month(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 5))
    came_in(client, "2026-11-30")
    assert client.get("/api/salary-month").get_json()["ask"] is None
    on(monkeypatch, date(2026, 12, 29))
    assert client.get("/api/salary-month").get_json()["ask"] is None
    on(monkeypatch, date(2026, 12, 30))
    assert client.get("/api/salary-month").get_json()["ask"] == {"month": "2027-01", "label": "January"}
    on(monkeypatch, date(2027, 1, 4))
    assert client.get("/api/salary-month").get_json()["ask"] == {"month": "2027-01", "label": "January"}
    came_in(client, "2026-12-31")
    assert client.get("/api/salary-month").get_json()["ask"] is None
    on(monkeypatch, date(2027, 2, 6))
    assert client.get("/api/salary-month").get_json()["ask"] is None


def test_changing_and_forgetting_a_salary_day(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 5))
    assert came_in(client, "2026-12-06").status_code == 422  # not yet
    came_in(client, "2026-11-30")
    sm = came_in(client, "2026-11-29").get_json()  # it was the day before
    assert len(sm["pay_days"]) == 1 and sm["current"]["start"] == "2026-11-29"
    sm = client.delete("/api/salary-month/2026-12").get_json()
    assert sm["on"] is False and sm["current"]["start"] == "2026-12-01"
    assert client.delete("/api/salary-month/nope").status_code == 422


def test_got_my_salary_in_the_box_logs_nothing(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 30))
    r = client.post("/api/log/propose", json={"text": "got my salary"}).get_json()
    assert r["model"] == "salary" and r["expenses"] == []
    assert r["salary"] == {"day": "2026-12-30", "month": "2027-01", "label": "January"}
    r = client.post("/api/log/propose", json={"text": "Salary credited yesterday"}).get_json()
    assert r["salary"]["day"] == "2026-12-29"
    assert client.get("/api/salary-month").get_json()["on"] is False  # asked first, not saved
    assert periods.salary_note("paid rent 5000 from salary", date(2026, 12, 30)) is None
    assert periods.salary_note("chai 40", date(2026, 12, 30)) is None
    assert periods.salary_note("gave mom 2000 when salary came", date(2026, 12, 30)) is None
