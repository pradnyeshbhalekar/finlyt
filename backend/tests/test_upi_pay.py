"""Scan & pay: /api/log/upi turns a payment made in a UPI app into a proposal."""

from __future__ import annotations

from datetime import datetime

import pytest

from finlyt_api.errors import ApiError
from finlyt_api.gemini import GExpense, GOwed, GPayment, GProposal
from finlyt_api.services import proposals
from finlyt_api.timeutil import IST

NOW = datetime(2026, 12, 16, 14, 40, tzinfo=IST)
PAID_AT = "2026-12-16T14:32:00+05:30"


@pytest.fixture(autouse=True)
def fixed_now(monkeypatch):
    monkeypatch.setattr("finlyt_api.routes.log.now_utc", lambda: NOW)


def pay(client, me, **changes):
    body = {
        "amount_paise": 12000,
        "payee_vpa": "chaipoint.1234@ybl",
        "payee_name": "CHAI POINT",
        "merchant_code": "5814",
        "account_id": me["acc"]["DNS Bank"],
        "paid_at": PAID_AT,
    } | changes
    resp = client.post("/api/log/upi", json=body)
    assert resp.status_code == 200, resp.get_json()
    return resp.get_json()


class Fake:
    def __init__(self, answer: GProposal | None = None, fail: bool = False) -> None:
        self.answer, self.fail = answer, fail
        self.calls: list[dict] = []

    def __call__(self, *, system, prompt, audio, audio_mime, images=None):
        self.calls.append({"system": system, "prompt": prompt})
        if self.fail:
            raise ApiError(503, "ai_busy", "The AI is busy")
        return self.answer, "fake-flash"


def answer(**parts) -> GProposal:
    values = {"transcript": "", "expenses": [], "settlements": [], "transfers": [], "ignored": [], "questions": []}
    return GProposal(**(values | parts))


def test_a_shop_is_one_expense_from_the_account_i_chose_without_ai(client, me):
    p = pay(client, me)  # no Gemini configured: rules only
    assert p["model"] == "upi" and p["ask_category"] is False
    (e,) = p["expenses"]
    assert e["description"] == "Chai Point"
    assert e["category_id"] == me["cat"]["Food"]
    assert e["total_paise"] == e["my_share_paise"] == 12000
    assert e["payments"] == [
        {"account_id": me["acc"]["DNS Bank"], "amount_paise": 12000, "bank_txn_id": None, "txn_label": None}
    ]
    assert e["occurred_at"] == PAID_AT
    assert e["issues"] == [] and p["questions"] == []


def test_the_merchant_code_picks_the_category_when_the_name_says_nothing(client, me):
    p = pay(client, me, payee_name="SHREE GANESH", merchant_code="5912")
    (e,) = p["expenses"]
    assert e["description"] == "Shree Ganesh"  # a merchant code means a shop, not "UPI to …"
    assert e["category_id"] == me["cat"]["Health"] and p["ask_category"] is False


def test_a_known_brand_is_named_and_filed(client, me):
    p = pay(client, me, payee_vpa="zomato@hdfcbank", payee_name="ZOMATO LIMITED", merchant_code="5812")
    (e,) = p["expenses"]
    assert e["description"] == "Zomato" and e["category_id"] == me["cat"]["Food"]


def test_a_person_with_nothing_to_go_on_is_asked_about(client, me):
    p = pay(client, me, payee_vpa="rahul.sharma22@okhdfc", payee_name="RAHUL SHARMA", merchant_code="0000")
    (e,) = p["expenses"]
    assert e["description"] == "UPI to Rahul Sharma"
    assert e["category_id"] == me["cat"]["Other"]
    assert p["ask_category"] is True and e["issues"] == []


def test_a_qr_with_no_real_name_is_a_plain_upi_payment(client, me):
    for name, vpa in [("PhonePeMerchant", "q123456789@ybl"), (None, "paytmqr2810050501@paytm"), ("Verified Merchant", "9876543210@ybl")]:
        p = pay(client, me, payee_name=name, payee_vpa=vpa, merchant_code=None)
        (e,) = p["expenses"]
        assert e["description"] == "UPI payment", (name, vpa)
        assert p["ask_category"] is True


def test_paying_back_exactly_what_i_owe_is_a_repayment(client, me):
    owed = client.post(
        "/api/log/commit",
        json={"debts": [{"person_name": "Rahul", "amount_paise": 20000, "description": "Movie", "category_id": me["cat"]["Entertainment"]}]},
    )
    assert owed.status_code == 201, owed.get_json()
    who = {"payee_vpa": "rahul.sharma22@okhdfc", "payee_name": "RAHUL SHARMA", "merchant_code": None}
    p = pay(client, me, amount_paise=20000, **who)
    assert p["expenses"] == []
    (r,) = p["repayments"]
    assert (r["person_name"], r["amount_paise"], r["account_id"]) == ("Rahul", 20000, me["acc"]["DNS Bank"])
    assert r["paid_at"] == PAID_AT
    assert len(r["issues"]) == 1 and "by first name only" in r["issues"][0]
    # A different amount isn't taken as paying him back.
    p = pay(client, me, amount_paise=5000, **who)
    assert p["repayments"] == [] and p["expenses"][0]["description"] == "UPI to Rahul Sharma"


def test_a_simple_note_names_the_entry_without_ai(client, me):
    p = pay(client, me, payee_name="RAHUL SHARMA", merchant_code=None, note="auto")
    assert p["model"] == "quick" and p["ask_category"] is False
    (e,) = p["expenses"]
    assert (e["description"], e["category_id"], e["total_paise"]) == ("Auto", me["cat"]["Transport"], 12000)
    assert e["payments"][0]["account_id"] == me["acc"]["DNS Bank"]  # not the usual account
    assert e["occurred_at"] == PAID_AT

    p = pay(client, me, note="chai 40, samosa 80 cash")
    assert [(e["description"], e["total_paise"]) for e in p["expenses"]] == [("Chai", 4000), ("Samosa", 8000)]
    assert all(e["payments"][0]["account_id"] == me["acc"]["DNS Bank"] for e in p["expenses"])


def test_any_other_note_goes_to_ai_and_the_payment_is_put_back(client, app, me):
    fake = Fake(
        answer(
            expenses=[
                GExpense(
                    description="Dinner at Chai Point",
                    category="Food",
                    time="2026-12-15 21:00",  # the model moved the day
                    total=120,
                    my_share=60,
                    payments=[GPayment(source="Kotak", amount=120)],  # and picked the usual account
                    owed_by=[GOwed(person="Rahul", amount=60)],
                )
            ]
        )
    )
    app.extensions["finlyt.gemini"] = fake
    p = pay(client, me, note="dinner, split with rahul")
    assert p["model"] == "fake-flash" and p["ask_category"] is False
    (e,) = p["expenses"]
    assert e["description"] == "Dinner at Chai Point"
    assert (e["total_paise"], e["my_share_paise"]) == (12000, 6000)
    assert e["dues"] == [{"person_name": "Rahul", "amount_paise": 6000}]
    assert e["payments"][0]["account_id"] == me["acc"]["DNS Bank"]
    assert e["occurred_at"] == PAID_AT and e["issues"] == []
    call = fake.calls[0]
    assert call["system"] == proposals.SYSTEM_PROMPT
    assert "I just paid ₹120 by UPI to Chai Point (a shop) from my DNS Bank account" in call["prompt"]
    assert "dinner, split with rahul" in call["prompt"]
    assert "chaipoint.1234@ybl" not in call["prompt"]  # the UPI ID isn't sent to the model


def test_a_reading_that_doesnt_add_up_is_flagged(client, app, me):
    app.extensions["finlyt.gemini"] = Fake(
        answer(
            expenses=[
                GExpense(description="Dinner", category="Food", time=None, total=100, my_share=100,
                         payments=[GPayment(source="Kotak", amount=100)], owed_by=[])
            ]
        )
    )  # fmt: skip
    p = pay(client, me, note="dinner with rahul, he paid the tip")
    (e,) = p["expenses"]
    assert any("You paid ₹120, but this adds up to ₹100" in i for i in e["issues"])


def test_the_payment_is_still_logged_when_ai_cant_read_the_note(client, app, me):
    app.extensions["finlyt.gemini"] = Fake(fail=True)
    p = pay(client, me, note="dinner, split with rahul")
    (e,) = p["expenses"]
    assert e["description"] == "Chai Point" and e["total_paise"] == 12000
    assert any("couldn't read your note" in i for i in e["issues"]) and p["ask_category"] is False

    app.extensions["finlyt.gemini"] = Fake(answer(questions=["Who is Rahul?"]))
    p = pay(client, me, note="dinner, split with rahul")
    assert p["expenses"][0]["total_paise"] == 12000 and p["questions"] == ["Who is Rahul?"]


def test_the_time_is_the_payments_unless_it_makes_no_sense(client, me):
    assert pay(client, me, paid_at=None)["expenses"][0]["occurred_at"] == "2026-12-16T14:40:00+05:30"
    assert pay(client, me, paid_at="2026-12-17T09:00:00+05:30")["expenses"][0]["occurred_at"] == "2026-12-16T14:40:00+05:30"
    assert pay(client, me, paid_at="2026-12-14T09:00:00+05:30")["expenses"][0]["occurred_at"] == "2026-12-14T09:00:00+05:30"


def test_bad_input_is_refused(client, me):
    def post(**changes):
        body = {"amount_paise": 12000, "payee_vpa": "shop@ybl", "account_id": me["acc"]["Kotak"]} | changes
        return client.post("/api/log/upi", json=body)

    assert post(amount_paise=0).status_code == 422
    assert post(payee_vpa="not a upi id").status_code == 422
    resp = post(account_id=999999)
    assert resp.status_code == 422 and resp.get_json()["error"]["code"] == "account_not_found"
    client.environ_base.pop("HTTP_AUTHORIZATION")
    assert post().status_code == 401
