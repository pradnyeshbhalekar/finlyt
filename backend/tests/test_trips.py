"""Trip budgets: parts with limits, nothing assumed, entries asked about, the month's plan."""

from __future__ import annotations

from datetime import date

from finlyt_api.gemini import GFuel, GTripItem, GTripTurn


def on(monkeypatch, day: date) -> None:
    for module in ("trips", "plan", "log", "expenses"):
        monkeypatch.setattr(f"finlyt_api.routes.{module}.today_ist", lambda: day)


def spend(client, me, when: str, category: str, rupees: int, description: str) -> dict:
    resp = client.post(
        "/api/expenses",
        json={
            "occurred_at": f"{when}T13:00:00+05:30",
            "description": description,
            "category_id": me["cat"][category],
            "payments": [{"account_id": me["acc"]["Kotak"], "amount_paise": rupees * 100}],
        },
    )
    assert resp.status_code == 201, resp.get_json()
    return resp.get_json()


ALIBAUG = {
    "name": "Alibaug trip",
    "place": "Alibaug",
    "starts_on": "2026-11-28",
    "ends_on": "2026-11-29",
    "people": 4,
    "items": [
        {"kind": "travel", "label": "Ferry there and back", "limit_paise": 600_00, "estimate": True},
        {"kind": "stay", "label": "Stay", "limit_paise": 1800_00, "paid_paise": 1000_00},
        {"kind": "travel_snacks", "day": "2026-11-28", "label": "Snacks on the way", "limit_paise": 100_00},
        {"kind": "lunch", "day": "2026-11-28", "label": "Lunch", "status": "sorted"},
        {"kind": "snacks", "day": "2026-11-28", "label": "Evening snacks", "status": "sorted"},
        {"kind": "dinner", "day": "2026-11-28", "label": "Dinner", "status": "sorted"},
        {"kind": "breakfast", "day": "2026-11-29", "label": "Breakfast", "status": "sorted"},
        {"kind": "lunch", "day": "2026-11-29", "label": "Lunch", "limit_paise": 400_00},
        {"kind": "snacks", "day": "2026-11-29", "label": "Evening snacks", "limit_paise": 150_00},
    ],
}


def make_trip(client) -> dict:
    resp = client.post("/api/trips", json=ALIBAUG)
    assert resp.status_code == 201, resp.get_json()
    return resp.get_json()


def by_label(trip: dict, label: str, day: str | None = None) -> dict:
    return next(i for i in trip["items"] if i["label"] == label and i["day"] == day)


def test_a_trip_and_its_open_questions(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 21))
    trip = make_trip(client)
    assert trip["state"] == "upcoming"
    assert trip["limit_paise"] == (600 + 1800 + 100 + 400 + 150) * 100
    assert trip["paid_paise"] == 1000_00
    assert trip["left_paise"] == 2050_00
    # Whole-trip parts first, then each day in the order of the day.
    assert [i["label"] for i in trip["items"]][:3] == ["Ferry there and back", "Stay", "Snacks on the way"]
    # Unknown things are questions, never filled in: is the advance logged, is the estimate right.
    kinds = {(q["kind"], by_id(trip, q["item_id"])["label"]) for q in trip["questions"]}
    assert kinds == {("paid_logged", "Stay"), ("estimate", "Ferry there and back")}
    assert by_label(trip, "Stay")["paid_logged"] is None

    listed = client.get("/api/trips").get_json()["trips"]
    assert listed[0]["id"] == trip["id"] and listed[0]["question_count"] == 2


def by_id(trip: dict, item_id: int) -> dict:
    return next(i for i in trip["items"] if i["id"] == item_id)


def test_setting_a_limit_myself_ends_the_estimate(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 21))
    trip = make_trip(client)
    ferry = by_label(trip, "Ferry there and back")
    trip = client.patch(f"/api/trips/{trip['id']}/items/{ferry['id']}", json={"limit_paise": 700_00}).get_json()
    ferry = by_id(trip, ferry["id"])
    assert ferry["limit_paise"] == 700_00 and ferry["estimate"] is False
    assert {q["kind"] for q in trip["questions"]} == {"paid_logged"}


def test_logging_the_advance(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 21))
    trip = make_trip(client)
    stay = by_label(trip, "Stay")
    resp = client.post(
        f"/api/trips/{trip['id']}/items/{stay['id']}/log-paid",
        json={"account_id": me["acc"]["Kotak"], "occurred_at": "2026-11-15T10:00:00+05:30"},
    )
    assert resp.status_code == 201, resp.get_json()
    trip = resp.get_json()
    stay = by_id(trip, stay["id"])
    assert stay["paid_logged"] is True
    # The entry exists, but it isn't counted twice: the stay still has 800 to pay.
    assert stay["spent_paise"] == 0 and stay["left_paise"] == 800_00
    assert [e["trip_prepaid"] for e in trip["entries"]] == [True]
    assert trip["left_paise"] == 2050_00
    again = client.post(
        f"/api/trips/{trip['id']}/items/{stay['id']}/log-paid",
        json={"account_id": me["acc"]["Kotak"], "occurred_at": "2026-11-15T10:00:00+05:30"},
    )
    assert again.status_code == 409


def test_entries_are_matched_by_their_words_or_asked_about(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 29))
    trip = make_trip(client)

    # "lunch" on the 29th names one part.
    saved = spend(client, me, "2026-11-29", "Food", 320, "Lunch at the beach shack")
    (note,) = saved["trip"]
    assert note["kind"] == "tagged"
    assert note["text"] == "Lunch: ₹320 of ₹400. ₹1,730 left for the trip."
    assert saved["trip_item_id"] == by_label(trip, "Lunch", "2026-11-29")["id"]

    # No word says which part: asked, and left alone until answered.
    saved = spend(client, me, "2026-11-29", "Shopping", 250, "Souvenirs")
    (note,) = saved["trip"]
    assert note["kind"] == "ask"
    assert saved["trip_id"] is None
    assert note["options"][-1] == {"trip_id": None, "trip_item_id": None, "label": "Not the trip"}
    assert note["options"][-2]["label"] == "Something else on the trip"

    # "chai" on the 28th fits two parts (snacks on the way, evening snacks): asked, the two first.
    saved = spend(client, me, "2026-11-28", "Food", 40, "chai")
    (note,) = saved["trip"]
    assert note["kind"] == "ask"
    assert [o["label"] for o in note["options"][:2]] == ["Snacks on the way, 28 Nov", "Evening snacks, 28 Nov"]

    # Answering it.
    option = note["options"][0]
    resp = client.put(f"/api/expenses/{saved['id']}/trip", json={"trip_id": option["trip_id"], "trip_item_id": option["trip_item_id"]})
    assert resp.status_code == 200, resp.get_json()
    assert resp.get_json()["text"].startswith("Snacks on the way: ₹40 of ₹100.")

    # An entry outside the trip's days isn't asked about.
    assert spend(client, me, "2026-11-27", "Food", 90, "lunch")["trip"] == []

    detail = client.get(f"/api/trips/{trip['id']}").get_json()
    assert detail["spent_paise"] == 360_00
    assert [e["description"] for e in detail["other_entries"]] == ["Souvenirs"]

    # Over a limit.
    saved = spend(client, me, "2026-11-29", "Food", 150, "more lunch")
    assert saved["trip"][0]["text"].startswith("Lunch: ₹70 over its ₹400.")

    # Taking an entry out again.
    resp = client.put(f"/api/expenses/{saved['id']}/trip", json={})
    assert resp.get_json()["trip_id"] is None


def test_the_month_sets_the_trip_aside(client, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 21))
    resp = client.post("/api/plan", json={"monthly_budget_paise": 20000_00, "daily_limit_paise": 500_00, "planned_items": []})
    assert resp.status_code == 201, resp.get_json()
    before = client.get("/api/plan").get_json()
    trip = make_trip(client)
    after = client.get("/api/plan").get_json()
    # 3,050 of limits, 1,000 already paid: 2,050 still to come out of the month.
    assert after["trips_left_paise"] == 2050_00
    assert after["available_paise"] == before["available_paise"] - 2050_00

    on(monkeypatch, date(2026, 11, 29))
    spend(client, me, "2026-11-29", "Food", 320, "lunch")
    spend(client, me, "2026-11-29", "Food", 60, "medicine")  # asked about, so an ordinary entry for now
    st = client.get("/api/plan").get_json()
    assert st["today_spent_paise"] == 60_00  # the trip's lunch isn't against today's limit
    assert st["spent_month_paise"] == 380_00
    assert st["trips_left_paise"] == 2050_00 - 320_00
    # The 28th, away on the trip with nothing else spent, adds nothing to the buffer.
    days_before_trip = 7  # 21st to 27th, 500 under each day
    assert st["buffer_paise"] == days_before_trip * 500_00

    client.delete(f"/api/trips/{trip['id']}")
    st = client.get("/api/plan").get_json()
    assert st["trips_left_paise"] == 0 and st["today_spent_paise"] == 380_00


def turn(**kw) -> GTripTurn:
    base = dict(
        reply="Here's the budget.", options=[], ready=True, name="Alibaug trip", place="Alibaug",
        starts_on="2026-11-28", ends_on="2026-11-29", people=4, total_cap=None, items=[],
    )  # fmt: skip
    base.update(kw)
    return GTripTurn(**base)


def test_the_chat_lists_what_is_still_unknown(client, app, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 21))
    seen = {}

    def planner(*, system, messages):
        seen["system"], seen["messages"] = system, messages
        return (
            turn(
                people=None,
                total_cap=1000,
                items=[
                    GTripItem(kind="travel", label="Car, both ways", status="to_spend", limit=0, estimate=True,
                              fuel=GFuel(distance_km=200, mileage_kmpl=20, fuel_price=105, tolls=150, sharing=4)),
                    GTripItem(kind="stay", label="Stay", status="to_spend", limit=1800, paid=1000),
                    GTripItem(kind="lunch", day="2026-11-28", label="Lunch", status="sorted"),
                    GTripItem(kind="dinner", day="2026-11-28", label="Dinner", status="sorted"),
                    GTripItem(kind="breakfast", day="2026-11-29", label="Breakfast", status="to_spend", limit=300, estimate=True),
                    GTripItem(kind="lunch", day="2026-11-29", label="Lunch", status="to_spend", limit=200, estimate=True),
                ],
            ),
            "fake",
        )  # fmt: skip

    app.extensions["finlyt.trip_planner"] = planner
    resp = client.post("/api/trips/chat", json={"messages": [{"role": "user", "text": "alibaug 28-29 nov"}]})
    assert resp.status_code == 200, resp.get_json()
    trip = resp.get_json()["trip"]
    assert "never assume" in seen["system"]
    car = trip["items"][0]
    # 200 km ÷ 20 × ₹105 + ₹150 tolls = ₹1,200, between four: ₹300.
    assert car["limit_paise"] == 300_00 and car["estimate"] is True
    assert trip["items"][1]["paid_logged"] is None
    assert trip["people_known"] is False
    issues = "\n".join(trip["issues"])
    assert "How many of you are going isn't known" in issues
    assert "28 Nov: nothing is said about breakfast" in issues
    assert "29 Nov: nothing is said about dinner" in issues
    assert "breakfast (₹300) is set higher than lunch (₹200)" in issues
    assert "more than the ₹1,000 you wanted" in issues
    # What it returns can be saved as it is.
    body = {k: trip[k] for k in ("name", "place", "starts_on", "ends_on", "people", "items")}
    assert client.post("/api/trips", json=body).status_code == 201


def test_the_chat_keeps_talking_without_dates(client, app, me, monkeypatch):
    on(monkeypatch, date(2026, 11, 21))
    app.extensions["finlyt.trip_planner"] = lambda *, system, messages: (
        turn(ready=False, reply="When are you going?", options=["This weekend"], starts_on=None, ends_on=None),
        "fake",
    )
    data = client.post("/api/trips/chat", json={"messages": []}).get_json()
    assert data["trip"] is None and data["options"] == ["This weekend"]


def test_someone_elses_trip_is_not_mine(client, me, monkeypatch):
    from tests.conftest import FRIEND, sign_in

    on(monkeypatch, date(2026, 11, 21))
    trip = make_trip(client)
    sign_in(client, FRIEND)
    assert client.get(f"/api/trips/{trip['id']}").status_code == 404
    assert client.get("/api/trips").get_json()["trips"] == []
