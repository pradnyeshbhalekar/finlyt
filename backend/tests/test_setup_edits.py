"""Changing setup things after they're saved: categories, trips, savings goal money, account kinds."""

from __future__ import annotations

from datetime import date, datetime

from finlyt_api.models import Account, Category, Person
from finlyt_api.services.proposals import LogContext
from finlyt_api.services.quick_parse import parse
from finlyt_api.timeutil import IST

from .conftest import FRIEND, sign_in
from .test_expenses import add_txn
from .test_trips import make_trip, on

# ── Categories ───────────────────────────────────────────────────────────────


def spend(client, me, category_id: int, rupees: int = 300, description: str = "Gym") -> dict:
    resp = client.post(
        "/api/expenses",
        json={
            "occurred_at": "2026-11-20T09:00:00+05:30",
            "description": description,
            "category_id": category_id,
            "payments": [{"account_id": me["acc"]["Kotak"], "amount_paise": rupees * 100}],
        },
    )
    assert resp.status_code == 201, resp.get_json()
    return resp.get_json()


def meta_names(client) -> list[str]:
    """The categories the app offers in its pickers. /meta lists hidden ones too, flagged, so entries in
    them keep their name and icon."""
    return [c["name"] for c in client.get("/api/meta").get_json()["categories"] if not c["hidden"]]


def hidden_in_meta(client) -> list[str]:
    return [c["name"] for c in client.get("/api/meta").get_json()["categories"] if c["hidden"]]


def test_adding_and_renaming_a_category(client, me):
    resp = client.post("/api/categories", json={"name": "  Pets   and  vet "})
    assert resp.status_code == 201, resp.get_json()
    pets = resp.get_json()
    assert pets["name"] == "Pets and vet" and pets["hidden"] is False and pets["entry_count"] == 0
    assert meta_names(client)[-1] == "Pets and vet"  # new ones go at the end

    # Names are yours alone, whatever the capitals.
    clash = client.post("/api/categories", json={"name": "food"})
    assert clash.status_code == 409 and clash.get_json()["error"]["code"] == "name_taken"
    assert client.patch(f"/api/categories/{pets['id']}", json={"name": "FOOD"}).status_code == 409
    assert client.post("/api/categories", json={"name": "   "}).status_code == 422

    renamed = client.patch(f"/api/categories/{pets['id']}", json={"name": "Pets"}).get_json()
    assert renamed["name"] == "Pets"
    # Changing only the capitals of its own name is fine.
    assert client.patch(f"/api/categories/{pets['id']}", json={"name": "PETS"}).get_json()["name"] == "PETS"

    # Someone else's category is theirs alone.
    sign_in(client, FRIEND)
    assert client.patch(f"/api/categories/{pets['id']}", json={"name": "Mine"}).status_code == 404
    assert client.post("/api/categories", json={"name": "PETS"}).status_code == 201


def test_hiding_a_category_keeps_its_entries(client, me):
    fitness = me["cat"]["Fitness"]
    entry = spend(client, me, fitness)

    resp = client.patch(f"/api/categories/{fitness}", json={"hidden": True})
    assert resp.status_code == 200, resp.get_json()
    assert resp.get_json()["hidden"] is True and resp.get_json()["entry_count"] == 1
    assert "Fitness" not in meta_names(client)
    assert hidden_in_meta(client) == ["Fitness"]  # still named on its entries
    assert client.get(f"/api/expenses/{entry['id']}").get_json()["category_id"] == fitness

    # Listed after the visible ones, so it can come back.
    items = client.get("/api/categories").get_json()["items"]
    assert items[-1]["name"] == "Fitness" and items[-1]["hidden"] is True
    assert all(not c["hidden"] for c in items[:-1])

    # Adding one by the same name offers the hidden one back instead of making a second.
    again = client.post("/api/categories", json={"name": "fitness"})
    assert again.status_code == 409
    assert again.get_json()["error"]["code"] == "name_hidden"
    assert again.get_json()["error"]["details"] == {"id": fitness}

    back = client.patch(f"/api/categories/{fitness}", json={"hidden": False}).get_json()
    assert back["hidden"] is False
    assert meta_names(client)[-1] == "Fitness"


def test_one_category_always_stays(client, me):
    ids = list(me["cat"].values())
    for cid in ids[:-1]:
        assert client.patch(f"/api/categories/{cid}", json={"hidden": True}).status_code == 200
    last = client.patch(f"/api/categories/{ids[-1]}", json={"hidden": True})
    assert last.status_code == 409 and last.get_json()["error"]["code"] == "last_category"


def test_putting_categories_in_order(client, me):
    cat = me["cat"]
    resp = client.put("/api/categories/order", json={"ids": [cat["Other"], cat["Food"]]})
    assert resp.status_code == 200, resp.get_json()
    names = meta_names(client)
    # The ones listed first, the rest after in their old order.
    assert names[:3] == ["Other", "Food", "Groceries"]
    assert len(names) == len(cat)

    client.patch(f"/api/categories/{cat['Gifts']}", json={"hidden": True})
    assert client.put("/api/categories/order", json={"ids": [cat["Gifts"]]}).status_code == 422
    assert client.put("/api/categories/order", json={"ids": [cat["Food"], cat["Food"]]}).status_code == 422
    assert client.put("/api/categories/order", json={"ids": [999_999]}).status_code == 422


def test_renamed_or_hidden_defaults_leave_notes_to_gemini():
    """The quick parser maps "chai" to Food only while Food is one of yours; otherwise the note goes
    to Gemini (None here), never a crash or a guess."""

    def ctx(names: list[str]) -> LogContext:
        return LogContext(
            accounts=[
                Account(id=1, name="Bank", kind="bank", is_primary=True),
                Account(id=2, name="Cash", kind="cash"),
            ],
            categories=[Category(id=i, name=n) for i, n in enumerate(names, 1)],
            people=[Person(id=1, name="Rahul", aliases=[])],
            txns=[],
        )

    now = datetime(2026, 11, 5, 20, 30, tzinfo=IST)
    assert parse("chai 40", ctx(["Food", "Transport", "Other"]), now=now) is not None
    assert parse("chai 40", ctx(["Eating out", "Transport", "Other"]), now=now) is None
    auto = parse("auto 120", ctx(["Eating out", "Transport"]), now=now)
    assert auto is not None and auto.expenses[0].category == "Transport"
    assert parse("auto 120", ctx(["Eating out"]), now=now) is None


# ── Trips ────────────────────────────────────────────────────────────────────


def test_changing_a_trips_details(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 21))
    trip = make_trip(client)
    change = {"name": "Alibaug with college friends", "people": 5, "notes": "Book the ferry"}
    resp = client.patch(f"/api/trips/{trip['id']}", json=change)
    assert resp.status_code == 200, resp.get_json()
    changed = resp.get_json()
    assert changed["name"] == "Alibaug with college friends" and changed["people"] == 5
    assert changed["notes"] == "Book the ferry" and changed["place"] == "Alibaug"
    # Limits are my share, so more people leave them as they were.
    assert changed["limit_paise"] == trip["limit_paise"]

    cleared = client.patch(f"/api/trips/{trip['id']}", json={"place": None, "notes": ""}).get_json()
    assert cleared["place"] is None and cleared["notes"] is None
    assert client.patch(f"/api/trips/{trip['id']}", json={"name": ""}).status_code == 422
    assert client.patch(f"/api/trips/{trip['id']}", json={"people": 0}).status_code == 422

    sign_in(client, FRIEND)
    assert client.patch(f"/api/trips/{trip['id']}", json={"name": "Mine"}).status_code == 404


def test_new_trip_dates_never_move_parts_on_a_guess(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 21))
    trip = make_trip(client)  # 28-29 Nov, with parts on both days
    url = f"/api/trips/{trip['id']}"

    # A day longer: every part still fits.
    longer = client.patch(url, json={"ends_on": "2026-11-30"}).get_json()
    assert (longer["starts_on"], longer["ends_on"]) == ("2026-11-28", "2026-11-30")

    # Put off a week without saying the parts move too: they'd be outside, so it's refused.
    resp = client.patch(url, json={"starts_on": "2026-12-05", "ends_on": "2026-12-06"})
    assert resp.status_code == 409
    error = resp.get_json()["error"]
    assert error["code"] == "parts_outside" and len(error["details"]["item_ids"]) == 7
    assert client.get(url).get_json()["starts_on"] == "2026-11-28"

    # Saying they move: each dated part moves a week; the whole-trip ones stay whole-trip.
    moved = client.patch(url, json={"starts_on": "2026-12-05", "ends_on": "2026-12-06", "move_days": True}).get_json()
    assert (moved["starts_on"], moved["ends_on"]) == ("2026-12-05", "2026-12-06")
    days = {(i["label"], i["day"]) for i in moved["items"]}
    assert ("Lunch", "2026-12-06") in days and ("Snacks on the way", "2026-12-05") in days
    assert ("Stay", None) in days

    # Shorter, with parts on the day that goes: refused, saying which.
    shorter = client.patch(url, json={"ends_on": "2026-12-05"})
    assert shorter.status_code == 409 and "Lunch" in shorter.get_json()["error"]["message"]

    assert client.patch(url, json={"ends_on": "2026-12-01"}).status_code == 422  # before it starts
    assert client.patch(url, json={"ends_on": "2027-02-20"}).status_code == 422  # over 60 days


def test_changing_what_a_part_is_and_its_day(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 21))
    trip = make_trip(client)
    lunch = next(i for i in trip["items"] if i["label"] == "Lunch" and i["day"] == "2026-11-29")
    url = f"/api/trips/{trip['id']}/items/{lunch['id']}"

    resp = client.patch(url, json={"kind": "brunch", "label": "Brunch at the beach", "day": "2026-11-28"})
    assert resp.status_code == 200, resp.get_json()
    items = resp.get_json()["items"]
    part = next(i for i in items if i["id"] == lunch["id"])
    assert (part["kind"], part["label"], part["day"]) == ("brunch", "Brunch at the beach", "2026-11-28")
    assert part["limit_paise"] == lunch["limit_paise"]
    # Shown in the usual order: whole trip first, then by day, brunch before lunch on the 28th.
    order = [(i["day"] or "", i["kind"]) for i in items]
    assert order.index(("2026-11-28", "brunch")) < order.index(("2026-11-28", "lunch"))
    assert order == sorted(order, key=lambda o: (o[0] != "", o[0]))

    whole = client.patch(url, json={"day": None}).get_json()
    assert next(i for i in whole["items"] if i["id"] == lunch["id"])["day"] is None
    # Not sending the day leaves it alone.
    same = client.patch(url, json={"label": "Brunch"}).get_json()
    assert next(i for i in same["items"] if i["id"] == lunch["id"])["day"] is None

    assert client.patch(url, json={"day": "2026-12-01"}).status_code == 422
    assert client.patch(url, json={"kind": "picnic"}).status_code == 422


# ── Savings goals: money in and out ──────────────────────────────────────────


def make_goal(client) -> dict:
    resp = client.post("/api/goals", json={"name": "New phone", "target_paise": 30000_00})
    assert resp.status_code == 201, resp.get_json()
    goal = resp.get_json()
    client.post(f"/api/goals/{goal['id']}/deposits", json={"amount_paise": 5000_00, "note": "Bonus"})
    return client.post(f"/api/goals/{goal['id']}/deposits", json={"amount_paise": -1000_00}).get_json()


def test_changing_money_put_towards_a_goal(client, me):
    goal = make_goal(client)
    put_in, taken_out = goal["deposits"][1], goal["deposits"][0]
    url = f"/api/goals/{goal['id']}/deposits/{put_in['id']}"

    change = {"amount_paise": 4000_00, "note": "Diwali bonus", "created_at": "2026-10-25T10:00:00+05:30"}
    resp = client.patch(url, json=change)
    assert resp.status_code == 200, resp.get_json()
    goal = resp.get_json()
    assert goal["saved_paise"] == 3000_00
    changed = next(d for d in goal["deposits"] if d["id"] == put_in["id"])
    assert changed["note"] == "Diwali bonus" and changed["created_at"].startswith("2026-10-25T10:00")
    # Newest first by when it happened.
    assert [d["id"] for d in goal["deposits"]] == [taken_out["id"], put_in["id"]]

    assert client.patch(url, json={"note": None}).get_json()["deposits"][1]["note"] is None
    # What's saved can't go below nothing, a zero changes nothing, and it can't be later than now.
    low = client.patch(url, json={"amount_paise": 500_00})
    assert low.status_code == 422 and low.get_json()["error"]["code"] == "not_enough"
    assert client.patch(url, json={"amount_paise": 0}).status_code == 422
    assert client.patch(url, json={"created_at": "2099-01-01T10:00:00+05:30"}).status_code == 422

    # Deleting what was put in while some was taken out of it: refused until that's sorted.
    gone = client.delete(url)
    assert gone.status_code == 409 and gone.get_json()["error"]["code"] == "not_enough"
    goal = client.delete(f"/api/goals/{goal['id']}/deposits/{taken_out['id']}").get_json()
    assert goal["saved_paise"] == 4000_00 and len(goal["deposits"]) == 1
    goal = client.delete(url).get_json()
    assert goal["saved_paise"] == 0 and goal["deposits"] == []
    assert client.delete(url).status_code == 404


def test_a_deposit_belongs_to_its_goal(client, me):
    goal = make_goal(client)
    other = client.post("/api/goals", json={"name": "Emergency fund", "target_paise": 50000_00}).get_json()
    deposit_id = goal["deposits"][0]["id"]
    assert client.patch(f"/api/goals/{other['id']}/deposits/{deposit_id}", json={"note": "x"}).status_code == 404
    assert client.delete(f"/api/goals/{other['id']}/deposits/{deposit_id}").status_code == 404
    sign_in(client, FRIEND)
    assert client.delete(f"/api/goals/{goal['id']}/deposits/{deposit_id}").status_code == 404


def test_archiving_a_goal_and_bringing_it_back(client, me):
    goal = make_goal(client)
    assert client.patch(f"/api/goals/{goal['id']}", json={"archived": True}).get_json()["archived"] is True
    listed = client.get("/api/goals").get_json()["items"]
    assert [g["archived"] for g in listed if g["id"] == goal["id"]] == [True]
    assert client.patch(f"/api/goals/{goal['id']}", json={"archived": False}).get_json()["archived"] is False


# ── Accounts: bank or cash ───────────────────────────────────────────────────


def test_changing_whether_an_account_is_bank_or_cash(client, me, app):
    wallet = client.post("/api/accounts", json={"name": "Wallet"}).get_json()
    assert wallet["kind"] == "bank"
    resp = client.patch(f"/api/accounts/{wallet['id']}", json={"kind": "cash"})
    assert resp.status_code == 200, resp.get_json()
    assert resp.get_json()["kind"] == "cash"
    assert client.patch(f"/api/accounts/{wallet['id']}", json={"kind": "bank"}).get_json()["kind"] == "bank"

    # Kotak had a bank's SMS parser set; as cash it wouldn't, but it has bank messages, so it stays.
    add_txn(app, me)
    kotak = client.patch(f"/api/accounts/{me['acc']['Kotak']}", json={"kind": "cash"})
    assert kotak.status_code == 409 and kotak.get_json()["error"]["code"] == "has_bank_messages"
    accounts = {a["name"]: a for a in client.get("/api/accounts").get_json()["items"]}
    assert accounts["Kotak"]["kind"] == "bank" and accounts["Kotak"]["bank_code"] == "kotak"

    # A bank account without messages loses its SMS parser when it becomes cash.
    dns = client.patch(f"/api/accounts/{me['acc']['DNS Bank']}", json={"kind": "cash"}).get_json()
    assert dns["kind"] == "cash" and dns["bank_code"] is None
    assert client.patch(f"/api/accounts/{wallet['id']}", json={"kind": "card"}).status_code == 422
