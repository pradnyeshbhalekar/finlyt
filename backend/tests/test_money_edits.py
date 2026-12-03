"""Fixing money records after they're saved: paybacks, money I owe, bank payments set aside, and
people."""

from __future__ import annotations

import itertools
from datetime import timedelta

from finlyt_api.models import BankTxn
from finlyt_api.timeutil import now_utc

from .conftest import FRIEND, sign_in
from .test_expenses import add_txn, lunch, txn_status

_refs = itertools.count(555000)


def recent_txn(app, me, *, amount_paise=20000, direction="credit", days_ago=2) -> int:
    """A bank payment from a couple of days ago, so it's still inside To log's window."""
    with app.app_context():
        s = app.extensions["finlyt.sessionmaker"]()
        txn = BankTxn(
            user_id=me["user"]["id"],
            account_id=me["acc"]["Kotak"],
            direction=direction,
            amount_paise=amount_paise,
            channel="upi",
            counterparty="rahul@okaxis",
            reference=f"777000{next(_refs)}",
            occurred_at=now_utc() - timedelta(days=days_ago),
        )
        s.add(txn)
        s.commit()
        txn_id = txn.id
        s.close()
    return txn_id


def two_lunches(client, me) -> tuple[int, int]:
    """Rahul owes ₹200 for each of two lunches (1 and 3 Nov)."""
    first = client.post("/api/expenses", json=lunch(me, occurred_at="2026-11-01T13:00:00+05:30"))
    second = client.post("/api/expenses", json=lunch(me, occurred_at="2026-11-03T13:00:00+05:30"))
    assert first.status_code == second.status_code == 201
    return first.get_json()["id"], second.get_json()["id"]


def due_of(client, expense_id: int) -> tuple[str, int]:
    due = client.get(f"/api/expenses/{expense_id}").get_json()["dues"][0]
    return due["status"], due["settled_paise"]


def paybacks(client) -> list[dict]:
    return [i for i in client.get("/api/activity").get_json()["items"] if i["type"] == "payback"]


def pay_back(client, **settlement) -> None:
    resp = client.post("/api/log/commit", json={"settlements": [{"person_name": "Rahul", **settlement}]})
    assert resp.status_code == 201, resp.get_json()


# ── Paybacks ─────────────────────────────────────────────────────────────────


def test_a_payback_is_one_row_with_its_ids_and_its_amount_can_change(client, me):
    first, second = two_lunches(client, me)
    pay_back(client, amount_paise=25000)  # ₹200 for the first lunch, ₹50 of the second
    [row] = paybacks(client)
    assert row["amount_paise"] == 25000 and len(row["settlement_ids"]) == 2
    assert row["person_id"] and row["bank_txn_id"] is None and row["method"] == "cash"

    # Any one of its ids is enough: the whole payback changes, spread oldest first again.
    resp = client.patch("/api/paybacks", json={"settlement_ids": row["settlement_ids"][1:], "amount_paise": 15000})
    assert resp.status_code == 200, resp.get_json()
    out = resp.get_json()
    assert out["amount_paise"] == 15000 and out["for"] == ["Lunch with Rahul"] and out["at"] == row["at"]
    assert due_of(client, first) == ("open", 15000)  # settled before, owed again in part
    assert due_of(client, second) == ("open", 0)
    [row] = paybacks(client)
    assert row["amount_paise"] == 15000 and row["settlement_ids"] == out["settlement_ids"]


def test_a_payback_can_move_in_time(client, me):
    first, _ = two_lunches(client, me)
    pay_back(client, amount_paise=20000, settled_at="2026-11-05T10:00:00+05:30")
    [row] = paybacks(client)
    resp = client.patch(
        "/api/paybacks", json={"settlement_ids": row["settlement_ids"], "settled_at": "2026-11-06T18:30:00+05:30"}
    )
    assert resp.status_code == 200, resp.get_json()
    [row] = paybacks(client)
    assert row["at"] == "2026-11-06T18:30:00+05:30" and row["amount_paise"] == 20000
    assert due_of(client, first) == ("settled", 20000)


def test_a_payback_can_not_become_more_than_they_owe(client, me):
    first, second = two_lunches(client, me)
    pay_back(client, amount_paise=25000)
    [row] = paybacks(client)
    resp = client.patch("/api/paybacks", json={"settlement_ids": row["settlement_ids"], "amount_paise": 50000})
    assert resp.status_code == 422 and resp.get_json()["error"]["code"] == "overpaid"
    # Nothing changed.
    assert due_of(client, first) == ("settled", 20000)
    assert due_of(client, second) == ("open", 5000)
    assert client.patch("/api/paybacks", json={"settlement_ids": row["settlement_ids"]}).status_code == 422


def test_deleting_a_payback_reopens_the_dues_and_unlocks_the_split(client, me):
    first, second = two_lunches(client, me)
    pay_back(client, amount_paise=25000)
    split = {"dues": [{"person_name": "Rahul", "amount_paise": 10000}]}
    locked = client.patch(f"/api/expenses/{first}", json=split)
    assert locked.status_code == 409 and locked.get_json()["error"]["code"] == "dues_have_paybacks"

    [row] = paybacks(client)
    assert client.delete("/api/paybacks", json={"settlement_ids": row["settlement_ids"]}).status_code == 204
    assert paybacks(client) == []
    assert due_of(client, first) == ("open", 0)
    assert due_of(client, second) == ("open", 0)
    balances = client.get("/api/people/balances").get_json()
    assert balances["owed_to_me"][0]["amount_paise"] == 40000

    resp = client.patch(f"/api/expenses/{first}", json=split)
    assert resp.status_code == 200, resp.get_json()
    assert client.delete("/api/paybacks", json={"settlement_ids": row["settlement_ids"]}).status_code == 404


def test_a_upi_payback_keeps_its_credit(client, app, me):
    first, _ = two_lunches(client, me)
    credit = add_txn(app, me, amount_paise=30000, direction="credit")
    pay_back(client, amount_paise=25000, bank_txn_id=credit)
    assert txn_status(app, credit) == "payback"
    [row] = paybacks(client)
    assert row["bank_txn_id"] == credit and row["method"] == "txn"

    # Still the same credit, and no more than it brought in.
    too_much = client.patch("/api/paybacks", json={"settlement_ids": row["settlement_ids"], "amount_paise": 35000})
    assert too_much.status_code == 422 and too_much.get_json()["error"]["code"] == "txn_overallocated"
    resp = client.patch("/api/paybacks", json={"settlement_ids": row["settlement_ids"], "amount_paise": 30000})
    assert resp.status_code == 200, resp.get_json()
    assert resp.get_json()["bank_txn_id"] == credit and resp.get_json()["method"] == "txn"
    assert txn_status(app, credit) == "payback"

    # Deleted: the credit goes back to To log.
    assert client.delete("/api/paybacks", json={"settlement_ids": resp.get_json()["settlement_ids"]}).status_code == 204
    assert txn_status(app, credit) == "pending"
    assert due_of(client, first) == ("open", 0)


def test_an_imported_payback_stays_part_of_its_import(client, me):
    client.post("/api/expenses", json=lunch(me, occurred_at="2026-11-01T13:00:00+05:30"))
    entry = {
        "kind": "payback",
        "occurred_at": "2026-11-02T10:00:00+05:30",
        "description": "Rahul paid back",
        "amount_paise": 10000,
        "person_name": "Rahul",
    }
    result = client.post("/api/import/commit", json={"entries": [entry]})
    assert result.status_code == 201, result.get_json()
    [row] = paybacks(client)
    assert row["method"] == "import"
    resp = client.patch("/api/paybacks", json={"settlement_ids": row["settlement_ids"], "amount_paise": 15000})
    assert resp.status_code == 200 and resp.get_json()["method"] == "import"

    # Undoing the import still takes it away.
    batch_id = result.get_json()["batch_id"]
    assert client.delete(f"/api/import/batches/{batch_id}").status_code in (200, 204)
    assert paybacks(client) == []


def test_paybacks_are_private_and_one_at_a_time(client, me, engine):
    two_lunches(client, me)
    pay_back(client, amount_paise=5000, settled_at="2026-11-05T10:00:00+05:30")
    pay_back(client, amount_paise=5000, settled_at="2026-11-06T10:00:00+05:30")
    rows = paybacks(client)
    assert len(rows) == 2
    both = rows[0]["settlement_ids"] + rows[1]["settlement_ids"]
    mixed = client.patch("/api/paybacks", json={"settlement_ids": both, "amount_paise": 100})
    assert mixed.status_code == 422 and mixed.get_json()["error"]["code"] == "not_one_payback"

    sign_in(client, FRIEND)
    assert client.delete("/api/paybacks", json={"settlement_ids": rows[0]["settlement_ids"]}).status_code == 404
    assert client.patch("/api/paybacks", json={"settlement_ids": both, "amount_paise": 100}).status_code == 404


# ── Money I owe ──────────────────────────────────────────────────────────────


def owe(client, me, rupees=300, person="Aaditya") -> dict:
    body = {
        "debts": [
            {
                "person_name": person,
                "amount_paise": rupees * 100,
                "description": "Movie ticket",
                "category_id": me["cat"]["Entertainment"],
                "occurred_at": "2026-11-02T20:00:00+05:30",
            }
        ]
    }
    assert client.post("/api/log/commit", json=body).status_code == 201
    return next(i for i in client.get("/api/activity").get_json()["items"] if i["type"] == "debt")


def test_money_i_owe_can_be_changed(client, me):
    debt = owe(client, me)
    assert debt["person_id"] and debt["expense_id"] is None
    resp = client.patch(
        f"/api/debts/{debt['id']}",
        json={
            "person_name": "neha",
            "amount_paise": 25000,
            "description": "Movie and popcorn",
            "category_id": me["cat"]["Food"],
            "occurred_at": "2026-11-03T21:00:00+05:30",
        },
    )
    assert resp.status_code == 200, resp.get_json()
    out = resp.get_json()
    assert (out["person"], out["amount_paise"], out["description"]) == ("Neha", 25000, "Movie and popcorn")
    assert out["category_id"] == me["cat"]["Food"] and out["at"] == "2026-11-03T21:00:00+05:30"
    assert client.get("/api/people/balances").get_json()["i_owe"][0]["name"] == "Neha"

    assert client.patch(f"/api/debts/{debt['id']}", json={"category_id": None}).get_json()["category_id"] is None
    bad = client.patch(f"/api/debts/{debt['id']}", json={"category_id": 999999})
    assert bad.status_code == 422 and bad.get_json()["error"]["code"] == "unknown_category"
    both = client.patch(f"/api/debts/{debt['id']}", json={"person_id": debt["person_id"], "person_name": "X"})
    assert both.status_code == 422


def test_paid_back_debts_keep_who_and_how_much_until_the_repayment_goes(client, me):
    debt = owe(client, me)
    resp = client.post("/api/log/commit", json={"repayments": [{"person_name": "Aaditya", "amount_paise": 30000}]})
    assert resp.status_code == 201, resp.get_json()
    debt = next(i for i in client.get("/api/activity").get_json()["items"] if i["type"] == "debt")
    assert debt["status"] == "settled" and debt["expense_id"]

    refused = client.patch(f"/api/debts/{debt['id']}", json={"amount_paise": 20000})
    assert refused.status_code == 409 and refused.get_json()["error"]["code"] == "debt_settled"
    assert client.patch(f"/api/debts/{debt['id']}", json={"person_name": "Neha"}).status_code == 409
    # The same values, or anything else, are fine.
    ok = client.patch(
        f"/api/debts/{debt['id']}",
        json={"person_name": "aaditya", "amount_paise": 30000, "description": "Movie ticket at PVR"},
    )
    assert ok.status_code == 200 and ok.get_json()["description"] == "Movie ticket at PVR"

    # Deleting the repayment makes it owed again, and then it can change.
    assert client.delete(f"/api/expenses/{debt['expense_id']}").status_code == 204
    debt = next(i for i in client.get("/api/activity").get_json()["items"] if i["type"] == "debt")
    assert (debt["status"], debt["settled_at"], debt["expense_id"]) == ("open", None, None)
    assert client.get("/api/people/balances").get_json()["i_owe"][0]["amount_paise"] == 30000
    assert client.patch(f"/api/debts/{debt['id']}", json={"amount_paise": 20000}).status_code == 200


def test_money_i_owe_can_be_deleted(client, me):
    debt = owe(client, me)
    sign_in(client, FRIEND)
    assert client.delete(f"/api/debts/{debt['id']}").status_code == 404
    assert client.patch(f"/api/debts/{debt['id']}", json={"description": "x"}).status_code == 404
    sign_in(client)
    assert client.delete(f"/api/debts/{debt['id']}").status_code == 204
    assert not [i for i in client.get("/api/activity").get_json()["items"] if i["type"] == "debt"]
    assert client.get("/api/people/balances").get_json()["i_owe"] == []


def test_deleting_a_paid_back_debt_keeps_the_repayment(client, me):
    owe(client, me)
    client.post("/api/log/commit", json={"repayments": [{"person_name": "Aaditya", "amount_paise": 30000}]})
    debt = next(i for i in client.get("/api/activity").get_json()["items"] if i["type"] == "debt")
    assert client.delete(f"/api/debts/{debt['id']}").status_code == 204
    assert client.get(f"/api/expenses/{debt['expense_id']}").status_code == 200


# ── Bank payments set aside ──────────────────────────────────────────────────


def test_a_set_aside_payment_can_switch_or_go_back_to_log(client, app, me):
    txn = recent_txn(app, me)
    assert client.post(f"/api/txns/{txn}/resolve", json={"status": "income"}).status_code == 200
    resp = client.patch(f"/api/txns/{txn}", json={"status": "transfer"})
    assert resp.status_code == 200 and resp.get_json()["status"] == "transfer"
    bank = [i for i in client.get("/api/activity").get_json()["items"] if i["type"] == "bank"]
    assert [(b["id"], b["status"]) for b in bank] == [(txn, "transfer")]

    assert client.patch(f"/api/txns/{txn}", json={"status": "pending"}).get_json()["status"] == "pending"
    assert txn in [t["id"] for t in client.get("/api/txns").get_json()["items"]]
    assert client.patch(f"/api/txns/{txn}", json={"status": "ignored"}).get_json()["status"] == "ignored"
    assert client.patch(f"/api/txns/{txn}", json={"status": "logged"}).status_code == 422


def test_set_aside_refuses_what_it_should(client, app, me):
    # Linked to an entry: delete the entry instead.
    debit = add_txn(app, me, amount_paise=45000)
    body = lunch(me, payments=[{"account_id": me["acc"]["Kotak"], "amount_paise": 45000, "bank_txn_id": debit}])
    assert client.post("/api/expenses", json=body).status_code == 201
    in_use = client.patch(f"/api/txns/{debit}", json={"status": "ignored"})
    assert in_use.status_code == 409 and in_use.get_json()["error"]["code"] == "txn_in_use"

    # Too old for To log: it would vanish.
    old = recent_txn(app, me, days_ago=20)
    client.post(f"/api/txns/{old}/resolve", json={"status": "ignored"})
    too_old = client.patch(f"/api/txns/{old}", json={"status": "pending"})
    assert too_old.status_code == 409 and too_old.get_json()["error"]["code"] == "too_old_for_to_log"
    assert client.patch(f"/api/txns/{old}", json={"status": "transfer"}).status_code == 200

    sign_in(client, FRIEND)
    assert client.patch(f"/api/txns/{old}", json={"status": "income"}).status_code == 404


# ── People ───────────────────────────────────────────────────────────────────


def people(client) -> dict[str, dict]:
    return {p["name"]: p for p in client.get("/api/people").get_json()["items"]}


def test_people_show_what_they_owe(client, me):
    client.post("/api/expenses", json=lunch(me))
    owe(client, me, rupees=150, person="Rahul")
    rahul = people(client)["Rahul"]
    assert (rahul["owes_me_paise"], rahul["i_owe_paise"]) == (20000, 15000)
    assert (rahul["dues_count"], rahul["debts_count"]) == (1, 1)
    assert rahul["aliases"] == []


def test_rename_and_forget_an_alias(client, app, me):
    client.post("/api/expenses", json=lunch(me))
    credit = add_txn(app, me, amount_paise=20000, direction="credit")
    pay_back(client, amount_paise=20000, bank_txn_id=credit)  # learns zomato@hdfcbank
    rahul = people(client)["Rahul"]
    assert rahul["aliases"] == ["zomato@hdfcbank"]

    resp = client.patch(f"/api/people/{rahul['id']}", json={"name": "Rahul  Sharma", "remove_aliases": ["Zomato@hdfcbank"]})
    assert resp.status_code == 200, resp.get_json()
    assert (resp.get_json()["name"], resp.get_json()["aliases"]) == ("Rahul Sharma", [])
    # Changing only the case of your own name is fine.
    assert client.patch(f"/api/people/{rahul['id']}", json={"name": "rahul sharma"}).status_code == 200
    assert client.get("/api/expenses?from=2026-11-01").get_json()["items"][0]["dues"][0]["person_name"] == "rahul sharma"


def test_a_name_someone_has_offers_a_merge(client, me):
    client.post("/api/expenses", json=lunch(me))
    client.post(
        "/api/expenses", json=lunch(me, dues=[{"person_name": "Rahul K", "amount_paise": 10000}], description="Chai")
    )
    owe(client, me, rupees=50, person="Rahul K")
    found = people(client)
    rahul, rahul_k = found["Rahul"], found["Rahul K"]

    taken = client.patch(f"/api/people/{rahul_k['id']}", json={"name": "rahul"})
    assert taken.status_code == 409
    error = taken.get_json()["error"]
    assert error["code"] == "name_taken" and error["details"] == {"person_id": rahul["id"], "name": "Rahul"}

    resp = client.post(f"/api/people/{rahul_k['id']}/merge", json={"into_person_id": rahul["id"]})
    assert resp.status_code == 200, resp.get_json()
    merged = resp.get_json()
    assert merged["name"] == "Rahul" and merged["aliases"] == ["rahul k"]
    assert (merged["owes_me_paise"], merged["i_owe_paise"], merged["dues_count"], merged["debts_count"]) == (
        30000,
        5000,
        2,
        1,
    )
    assert "Rahul K" not in people(client)

    # "Rahul K gave 100 back" still finds him.
    resp = client.post("/api/log/commit", json={"settlements": [{"person_name": "Rahul K", "amount_paise": 10000}]})
    assert resp.status_code == 201, resp.get_json()


def test_merge_and_delete_refuse_what_they_should(client, me):
    client.post("/api/expenses", json=lunch(me))
    rahul = people(client)["Rahul"]
    same = client.post(f"/api/people/{rahul['id']}/merge", json={"into_person_id": rahul["id"]})
    assert same.status_code == 422
    in_use = client.delete(f"/api/people/{rahul['id']}")
    assert in_use.status_code == 409 and in_use.get_json()["error"]["code"] == "person_in_use"

    # Someone nothing links to any more (their entry was deleted) can go.
    expense = client.post(
        "/api/expenses", json=lunch(me, dues=[{"person_name": "Neha", "amount_paise": 10000}])
    ).get_json()
    client.delete(f"/api/expenses/{expense['id']}")
    neha = people(client)["Neha"]
    assert neha["dues_count"] == 0
    assert client.delete(f"/api/people/{neha['id']}").status_code == 204
    assert "Neha" not in people(client)

    sign_in(client, FRIEND)
    assert client.get("/api/people").get_json()["items"] == []
    assert client.patch(f"/api/people/{rahul['id']}", json={"name": "X"}).status_code == 404
    assert client.delete(f"/api/people/{rahul['id']}").status_code == 404
    client.post("/api/expenses", json=lunch(sign_in_meta(client)))
    mine = people(client)["Rahul"]
    assert client.post(f"/api/people/{mine['id']}/merge", json={"into_person_id": rahul["id"]}).status_code == 404


def sign_in_meta(client) -> dict:
    """The signed-in user's ids, in the shape `lunch` wants."""
    meta = client.get("/api/meta").get_json()
    return {
        "acc": {a["name"]: a["id"] for a in meta["accounts"]},
        "cat": {c["name"]: c["id"] for c in meta["categories"]},
    }
