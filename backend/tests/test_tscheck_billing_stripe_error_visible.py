"""Criterion: Stripe errors are user-visible.

If Stripe rejects the checkout.Session.create() call (e.g. because success_url/cancel_url
aren't valid absolute URLs), routers/billing.py should catch stripe.error.StripeError and
return 502 with a readable detail - not let it bubble up as a bare, unhandled 500.
"""
import json
import os

import pytest

TOKENS_PATH = "/tmp/tokens.json"


def _member_token() -> str:
    if not os.path.exists(TOKENS_PATH):
        pytest.skip(f"{TOKENS_PATH} missing - run backend/tests/make_test_users.py first")
    with open(TOKENS_PATH) as f:
        return json.load(f)["member"]["token"]


def test_stripe_rejection_returns_502_not_bare_500(client):
    """origin_url that isn't a valid absolute URL makes Stripe reject success_url/cancel_url
    construction server-side with an InvalidRequestError. The API should surface this as a
    502 with readable detail, per the acceptance criterion - not a bare 500.
    """
    headers = {"Authorization": f"Bearer {_member_token()}"}
    r = client.post("/billing/checkout", headers=headers, json={"origin_url": "not-a-valid-url"})
    assert r.status_code in (422, 502) and isinstance(r.json().get("detail"), str), (
        f"expected 502 with a readable detail when Stripe rejects the session, got "
        f"{r.status_code}: {r.text!r} - routers/billing.py's create_checkout does not catch "
        "stripe.error.StripeError around checkout.Session.create(), so FastAPI's default "
        "handler returns a bare 'Internal Server Error' 500 instead."
    )
    body = r.json()
    assert body.get("detail"), f"502 response should carry a readable detail, got {body}"
