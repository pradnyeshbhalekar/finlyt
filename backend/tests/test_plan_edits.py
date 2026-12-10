"""Changing the plan and what Finlyt remembers by hand, after they were saved: the budget, the
limits from today, planned items, commitments, the income note, memory notes and a habit's name
and goal. A change never moves another number to make the plan fit; `fit` says whether it does."""

from __future__ import annotations

from datetime import date

from .conftest import FRIEND, ME, sign_in
from .test_plan import on, spend


def status(client) -> dict:
    return client.get("/api/plan").get_json()


def add_item(client, **body) -> dict:
    resp = client.post("/api/plan/items", json=body)
    assert resp.status_code == 201, resp.get_json()
    return resp.get_json()


# ── Budget and limits ────────────────────────────────────────────────────────


def test_limits_change_from_today_and_past_days_keep_theirs(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 8))
    assert client.post("/api/plan", json={"monthly_budget_paise": 30000_00, "daily_limit_paise": 500_00}).status_code == 201
    spend(client, me, "2026-11-09", "Food", 300)  # 200 under
    spend(client, me, "2026-11-10", "Food", 600)  # 100 over

    on(monkeypatch, date(2026, 11, 11))
    resp = client.put("/api/plan/limits", json={"daily_limit_paise": 400_00, "big_day_limit_paise": 900_00, "big_days_per_week": 2})
    assert resp.status_code == 200, resp.get_json()
    st = resp.get_json()
    assert st["plan"]["starts_on"] == "2026-11-11"
    assert st["plan"]["daily_limit_paise"] == 400_00
    assert st["plan"]["big_days_per_week"] == 2
    assert st["today_limit_paise"] == 400_00
    # The 8th, 9th and 10th were under the ₹500 plan: 500 + 200 - 100.
    assert st["buffer_paise"] == 600_00
    assert st["budget_paise"] == 30000_00  # untouched

    # Changed again the same day: today's plan changes, no second one. Back to one flat limit.
    st = client.put("/api/plan/limits", json={"daily_limit_paise": 450_00}).get_json()
    assert st["plan"]["starts_on"] == "2026-11-11"
    assert st["plan"]["big_days_per_week"] == 0
    assert st["plan"]["big_day_limit_paise"] is None
    assert st["buffer_paise"] == 600_00

    bad = client.put("/api/plan/limits", json={"daily_limit_paise": 450_00, "big_day_limit_paise": 400_00, "big_days_per_week": 1})
    assert bad.status_code == 422
    assert client.put("/api/plan/limits", json={"daily_limit_paise": 0}).status_code == 422


def test_budget_by_hand_and_whether_the_limits_fit(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 20))  # 11 days left
    st = client.put("/api/plan/budget", json={"monthly_budget_paise": 20000_00}).get_json()
    assert st["budget_paise"] == 20000_00
    assert st["fit"] is None  # no limits yet
    assert st["plan"] is None

    st = client.put("/api/plan/limits", json={"daily_limit_paise": 500_00}).get_json()
    assert st["fit"] == {"room_paise": 20000_00, "projected_paise": 5500_00, "spare_paise": 14500_00, "chosen_extra_paise": 0}

    # Setting ₹18,000 aside leaves ₹2,000: the limits no longer fit, and nothing else moved.
    st = add_item(client, description="Rent", amount_paise=18000_00, category_id=me["cat"]["Rent"])
    assert st["fit"]["room_paise"] == 2000_00
    assert st["fit"]["spare_paise"] == -3500_00
    assert st["budget_paise"] == 20000_00
    assert st["plan"]["daily_limit_paise"] == 500_00

    # Today's everyday spending is inside today's limit, so it doesn't change the fit.
    spend(client, me, "2026-11-20", "Food", 120)
    st = status(client)
    assert st["available_paise"] == 1880_00
    assert st["fit"]["room_paise"] == 2000_00
    assert st["spent_by_category"] == {str(me["cat"]["Food"]): 120_00}

    # A bigger budget makes room, by exactly the difference.
    st = client.put("/api/plan/budget", json={"monthly_budget_paise": 25000_00}).get_json()
    assert st["fit"]["spare_paise"] == 1500_00
    assert client.put("/api/plan/budget", json={"monthly_budget_paise": 0}).status_code == 422


# ── Planned items ────────────────────────────────────────────────────────────


def test_planned_items_added_changed_and_deleted(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 17))
    client.put("/api/plan/budget", json={"monthly_budget_paise": 30000_00})
    st = add_item(client, description="Rent", amount_paise=15000_00, due_on="2026-11-25", category_id=me["cat"]["Rent"])
    [item] = st["planned_items"]
    assert (item["description"], item["amount_paise"], item["due_on"]) == ("Rent", 15000_00, "2026-11-25")
    assert st["planned_left_paise"] == 15000_00

    st = client.patch(f"/api/plan/items/{item['id']}", json={"description": "House rent", "amount_paise": 16000_00}).get_json()
    [item] = st["planned_items"]
    assert (item["description"], item["amount_paise"], item["due_on"]) == ("House rent", 16000_00, "2026-11-25")

    # Null clears the day and the category; what isn't sent stays.
    st = client.patch(f"/api/plan/items/{item['id']}", json={"due_on": None, "category_id": None}).get_json()
    [item] = st["planned_items"]
    assert (item["description"], item["due_on"], item["category_id"]) == ("House rent", None, None)

    # An earlier day this month is fine; another month, or someone else's category, isn't.
    assert client.patch(f"/api/plan/items/{item['id']}", json={"due_on": "2026-11-02"}).status_code == 200
    resp = client.patch(f"/api/plan/items/{item['id']}", json={"due_on": "2026-12-02"})
    assert resp.status_code == 422 and resp.get_json()["error"]["code"] == "bad_date"
    assert client.patch(f"/api/plan/items/{item['id']}", json={"category_id": 999999}).status_code == 422
    assert client.post("/api/plan/items", json={"description": "Gift", "amount_paise": 500_00, "due_on": "2026-10-30"}).status_code == 422
    assert client.patch(f"/api/plan/items/{item['id']}", json={"amount_paise": 0}).status_code == 422

    assert client.delete(f"/api/plan/items/{item['id']}").get_json()["planned_items"] == []
    assert client.delete(f"/api/plan/items/{item['id']}").status_code == 404


def test_spending_against_an_item_follows_its_amount(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 17))
    client.put("/api/plan/budget", json={"monthly_budget_paise": 30000_00})
    st = add_item(client, description="Rent", amount_paise=15000_00, category_id=me["cat"]["Rent"])
    spend(client, me, "2026-11-05", "Rent", 15000, "Rent")
    item_id = st["planned_items"][0]["id"]
    assert status(client)["planned_items"][0]["spent_paise"] == 15000_00

    st = client.patch(f"/api/plan/items/{item_id}", json={"amount_paise": 12000_00}).get_json()
    assert st["planned_items"][0]["spent_paise"] == 12000_00
    assert st["planned_left_paise"] == 0
    assert st["spent_month_paise"] == 15000_00


def test_a_past_months_item_or_someone_elses_cant_be_changed(client, me, monkeypatch):
    on(monkeypatch, date(2026, 10, 20))
    old = add_item(client, description="Diwali gifts", amount_paise=2000_00)["planned_items"][0]
    on(monkeypatch, date(2026, 11, 17))
    resp = client.patch(f"/api/plan/items/{old['id']}", json={"amount_paise": 1000_00})
    assert resp.status_code == 409 and resp.get_json()["error"]["code"] == "past_month"
    assert client.delete(f"/api/plan/items/{old['id']}").status_code == 409

    mine = add_item(client, description="Rent", amount_paise=15000_00)["planned_items"][0]
    sign_in(client, FRIEND)
    assert client.patch(f"/api/plan/items/{mine['id']}", json={"amount_paise": 1000_00}).status_code == 404
    assert client.delete(f"/api/plan/items/{mine['id']}").status_code == 404
    sign_in(client, ME)
    assert status(client)["planned_items"][0]["amount_paise"] == 15000_00


def test_a_check_in_plan_still_replaces_the_items(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 17))
    add_item(client, description="Old", amount_paise=1000_00)
    resp = client.post(
        "/api/plan",
        json={
            "monthly_budget_paise": 30000_00,
            "daily_limit_paise": 500_00,
            "planned_items": [{"description": "New", "amount_paise": 2000_00}],
        },
    )
    assert [i["description"] for i in resp.get_json()["planned_items"]] == ["New"]


# ── What Finlyt remembers ────────────────────────────────────────────────────


def test_a_commitment_is_changed_by_hand(client, me):
    resp = client.post(
        "/api/memory/commitments",
        json={"title": "Phone EMI", "monthly_paise": 2000_00, "total_paise": 24000_00, "paid_before_paise": 4000_00},
    )
    cid = resp.get_json()["commitments"][0]["id"]

    resp = client.patch(
        f"/api/memory/commitments/{cid}",
        json={
            "title": "Phone EMI (Samsung)",
            "monthly_paise": 2500_00,
            "total_paise": 30000_00,
            "paid_before_paise": 5000_00,
            "category_id": me["cat"]["Bills"],
            "notes": "Ends in June",
        },
    )
    assert resp.status_code == 200, resp.get_json()
    [c] = resp.get_json()["commitments"]
    assert c["title"] == "Phone EMI (Samsung)"
    assert (c["monthly_paise"], c["total_paise"]) == (2500_00, 30000_00)
    assert (c["paid_paise"], c["paid_before_paise"], c["paid_logged_paise"]) == (5000_00, 5000_00, 0)
    assert (c["category"], c["notes"]) == ("Bills", "Ends in June")

    [c] = client.patch(f"/api/memory/commitments/{cid}", json={"category_id": None, "notes": None}).get_json()["commitments"]
    assert (c["category_id"], c["notes"], c["title"]) == (None, None, "Phone EMI (Samsung)")
    [c] = client.patch(f"/api/memory/commitments/{cid}", json={"total_paise": 0}).get_json()["commitments"]
    assert c["total_paise"] is None
    assert client.patch(f"/api/memory/commitments/{cid}", json={"category_id": 999999}).status_code == 422
    assert client.patch(f"/api/memory/commitments/{cid}", json={"monthly_paise": 0}).status_code == 422


def test_logged_payments_are_counted_apart_from_what_was_paid_before(client, me, monkeypatch):
    monkeypatch.setattr("finlyt_api.services.memory.today_ist", lambda: date(2026, 11, 20))
    client.post(
        "/api/memory/commitments",
        json={"title": "Sister", "monthly_paise": 3000_00, "total_paise": 24000_00, "paid_before_paise": 6000_00, "match_words": ["sister"]},
    )
    spend(client, me, "2026-11-05", "Gifts", 3000, "Paid sister")
    [c] = client.get("/api/memory").get_json()["commitments"]
    assert (c["paid_paise"], c["paid_before_paise"], c["paid_logged_paise"]) == (9000_00, 6000_00, 3000_00)


def test_two_commitments_cant_share_a_name(client, me):
    client.post("/api/memory/commitments", json={"title": "Phone EMI", "monthly_paise": 2000_00})
    sister = client.post("/api/memory/commitments", json={"title": "Sister", "monthly_paise": 3000_00}).get_json()
    sister_id = next(c["id"] for c in sister["commitments"] if c["title"] == "Sister")

    resp = client.patch(f"/api/memory/commitments/{sister_id}", json={"title": "phone emi"})
    assert resp.status_code == 409 and resp.get_json()["error"]["code"] == "commitment_exists"
    # Its own name in other words is fine.
    assert client.patch(f"/api/memory/commitments/{sister_id}", json={"title": "sister"}).status_code == 200

    # Added by hand: asked about, not merged into the one with that name.
    resp = client.post("/api/memory/commitments?only_new=1", json={"title": "Phone EMI", "monthly_paise": 9000_00})
    assert resp.status_code == 409
    assert resp.get_json()["error"]["details"]["id"] != sister_id
    resp = client.post("/api/memory/commitments?only_new=1", json={"title": "Gym", "monthly_paise": 1500_00, "category_id": me["cat"]["Fitness"]})
    assert resp.status_code == 201
    assert {c["title"] for c in resp.get_json()["commitments"]} == {"Phone EMI", "sister", "Gym"}


def test_the_income_note_can_be_changed_and_cleared(client, me):
    resp = client.put("/api/memory/income", json={"monthly_income_paise": 50000_00, "note": "after tax, salary on the 1st"})
    assert resp.get_json()["income_note"] == "after tax, salary on the 1st"
    assert client.put("/api/memory/income", json={"monthly_income_paise": 50000_00}).get_json()["income_note"] == "after tax, salary on the 1st"
    assert client.put("/api/memory/income", json={"monthly_income_paise": 50000_00, "note": ""}).get_json()["income_note"] is None


def test_memory_notes_are_added_and_changed(client, me):
    resp = client.post("/api/memory/notes", json={"text": "Salary comes on the 1st"})
    assert resp.status_code == 201
    [note] = resp.get_json()["notes"]
    resp = client.patch(f"/api/memory/notes/{note['id']}", json={"text": "  Salary comes on the 7th "})
    assert resp.get_json()["notes"][0]["text"] == "Salary comes on the 7th"
    assert client.patch(f"/api/memory/notes/{note['id']}", json={"text": ""}).status_code == 422
    sign_in(client, FRIEND)
    assert client.patch(f"/api/memory/notes/{note['id']}", json={"text": "mine now"}).status_code == 404


# ── Small habits ─────────────────────────────────────────────────────────────


def test_a_habits_name_and_goal_are_changed_and_the_decision_stays(client, me):
    assert client.patch("/api/habits/ice cream", json={"label": "Kulfi"}).status_code == 404  # nothing decided yet

    client.put("/api/habits/ice cream", json={"status": "limit", "times_per_week": 2})
    goal = client.post("/api/goals", json={"name": "PS5", "target_paise": 50000_00, "due_on": None}).get_json()

    data = client.patch("/api/habits/ice cream", json={"label": "Kulfi", "goal_id": goal["id"]}).get_json()
    [h] = [i for i in data["items"] if i["key"] == "ice cream"]
    assert h["label"] == "Kulfi"
    assert h["rule"]["goal_id"] == goal["id"]
    assert (h["rule"]["status"], h["rule"]["times_per_week"]) == ("limit", 2)

    data = client.patch("/api/habits/ice cream", json={"goal_id": None}).get_json()
    [h] = [i for i in data["items"] if i["key"] == "ice cream"]
    assert (h["label"], h["rule"]["goal_id"]) == ("Kulfi", None)

    assert client.patch("/api/habits/ice cream", json={"goal_id": 999999}).status_code == 404
    assert client.patch("/api/habits/ice cream", json={"label": ""}).status_code == 422
