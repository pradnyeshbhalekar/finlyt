"""The running count of what I have saved, the saving percentage, and what the spare is for."""

from __future__ import annotations

from datetime import date

from .test_plan import spend

MODULES = ("routes.savings", "routes.plan", "routes.saving", "routes.salary")


def on(monkeypatch, day: date) -> None:
    for module in MODULES:
        monkeypatch.setattr(f"finlyt_api.{module}.today_ist", lambda: day)


def test_nothing_is_counted_until_i_say_what_i_have(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 5))
    spend(client, me, "2026-11-10", "Food", 400)
    sv = client.get("/api/savings").get_json()
    assert sv == {"total_paise": 0, "started": False, "ask": None, "entries": []}


def test_the_month_that_ended_is_asked_about_not_assumed(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 5))
    client.put("/api/memory/income", json={"monthly_income_paise": 25000_00})
    spend(client, me, "2026-11-10", "Food", 16400)
    sv = client.put("/api/savings/start", json={"amount_paise": 40000_00}).get_json()
    assert sv["total_paise"] == 40000_00 and sv["started"] is True
    assert sv["ask"] == {"month": "2026-11", "label": "November", "income_paise": 25000_00, "spent_paise": 16400_00, "left_paise": 8600_00}

    assert client.put("/api/savings/month/2026-12", json={"amount_paise": 100}).status_code == 422  # not over
    sv = client.put("/api/savings/month/2026-11", json={"amount_paise": 8000_00}).get_json()
    assert sv["total_paise"] == 48000_00 and sv["ask"] is None
    assert sv["entries"][0]["label"] == "Saved from November"
    # Answering again changes it; 0 means nothing was saved, and still counts as answered.
    sv = client.put("/api/savings/month/2026-11", json={"amount_paise": 0}).get_json()
    assert sv["total_paise"] == 40000_00 and sv["ask"] is None
    assert sv["entries"][0]["label"] == "Nothing saved from November"
    # Removing the answer: asked again.
    sv = client.delete(f"/api/savings/{sv['entries'][0]['id']}").get_json()
    assert sv["ask"]["month"] == "2026-11"


def test_a_month_with_nothing_logged_is_not_asked_about(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 5))
    sv = client.put("/api/savings/start", json={"amount_paise": 0}).get_json()
    assert sv["started"] is True and sv["ask"] is None


def test_the_question_follows_the_salary_month(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 30))
    client.put("/api/savings/start", json={"amount_paise": 1000_00})
    spend(client, me, "2026-12-10", "Food", 300)
    assert client.get("/api/savings").get_json()["ask"] is None  # November: nothing logged
    client.put("/api/salary-month", json={"day": "2026-12-30"})  # January has started
    assert client.get("/api/savings").get_json()["ask"]["month"] == "2026-12"


def test_adding_taking_out_and_changing(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 5))
    client.put("/api/savings/start", json={"amount_paise": 5000_00})
    resp = client.post("/api/savings", json={"amount_paise": 2000_00, "note": "Bonus"})
    assert resp.status_code == 201 and resp.get_json()["total_paise"] == 7000_00
    sv = client.post("/api/savings", json={"amount_paise": -3000_00, "note": "Phone repair"}).get_json()
    assert sv["total_paise"] == 4000_00
    out = sv["entries"][0]
    assert out["kind"] == "take_out" and out["amount_paise"] == -3000_00
    assert client.post("/api/savings", json={"amount_paise": -5000_00}).status_code == 422  # below zero
    assert client.post("/api/savings", json={"amount_paise": 0}).status_code == 422
    sv = client.patch(f"/api/savings/{out['id']}", json={"amount_paise": 1000_00}).get_json()
    assert sv["total_paise"] == 6000_00 and sv["entries"][0]["amount_paise"] == -1000_00
    # The starting amount can be corrected, but not to below what was taken out since.
    assert client.put("/api/savings/start", json={"amount_paise": 0}).get_json()["total_paise"] == 1000_00
    client.delete(f"/api/savings/{sv['entries'][1]['id']}")  # the bonus
    assert client.get("/api/savings").status_code == 200
    assert client.delete("/api/savings/999999").status_code == 404


def test_saving_a_percentage_of_income(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 5))
    client.put("/api/memory/income", json={"monthly_income_paise": 25000_00})
    sp = client.put("/api/saving", json={"target_paise": None, "percent": 30}).get_json()
    assert sp["target_paise"] == 7500_00 and sp["target_is_set"] is True and sp["target_percent"] == 30
    client.put("/api/memory/income", json={"monthly_income_paise": 30000_00})  # it follows my income
    assert client.get("/api/saving").get_json()["target_paise"] == 9000_00
    sp = client.put("/api/saving", json={"target_paise": 8000_00}).get_json()  # an amount wins
    assert sp["target_paise"] == 8000_00 and sp["target_percent"] is None
    sp = client.put("/api/saving", json={"target_paise": None}).get_json()  # back to the suggestion
    assert sp["target_is_set"] is False and sp["target_percent"] is None
    assert client.put("/api/saving", json={"target_paise": None, "percent": 95}).status_code == 422
    client.put("/api/savings/start", json={"amount_paise": 12000_00})
    assert client.get("/api/saving").get_json()["saved_total_paise"] == 12000_00


def test_what_the_spare_is_for(client, me, monkeypatch):
    on(monkeypatch, date(2026, 12, 5))
    assert client.put("/api/plan/spare", json={"spare_for": "cushion"}).status_code == 422  # no budget
    client.put("/api/memory/income", json={"monthly_income_paise": 25000_00})
    client.post("/api/plan", json={"monthly_budget_paise": 17000_00, "daily_limit_paise": 100_00, "planned_items": []})
    st = client.get("/api/plan").get_json()
    assert st["spare_for"] is None and st["fit"]["spare_paise"] == 17000_00 - 100_00 * 27
    assert st["income_paise"] == 25000_00 and st["outside_budget_paise"] == 8000_00
    st = client.put("/api/plan/spare", json={"spare_for": "cushion"}).get_json()
    assert st["spare_for"] == "cushion"
    assert client.put("/api/plan/spare", json={"spare_for": None}).get_json()["spare_for"] is None
    assert client.put("/api/plan/spare", json={"spare_for": "party"}).status_code == 422
