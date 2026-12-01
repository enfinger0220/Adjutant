"""Criterion: Checkout creates a one-time $10 Stripe payment.

A signed-in NON-admin member POSTing /api/billing/checkout should get 200 with a
checkout.stripe.com URL (mode=payment, $10, no subscription). Unauthenticated -> 401.
"""
import json
import os

import pytest

TOKENS_PATH = "/tmp/tokens.json"


def _member_token() -> str:
    if not os.path.exists(TOKENS_PATH):
        pytest.skip(f"{TOKENS_PATH} missing - run backend/tests/make_test_users.py first")
    with open(TOKENS_PATH) as f:
        data = json.load(f)
    return data["member"]["token"]


def test_checkout_unauthenticated_401(client):
    r = client.post("/billing/checkout", json={"origin_url": "https://example.com"})
    assert r.status_code == 401, r.text


def test_checkout_creates_stripe_session_for_member(client):
    """Non-admin member checkout should return 200 with a checkout.stripe.com URL.

    STRIPE_API_KEY is now a proper TEST SECRET key (sk_test_...) - the old wrong-key-type
    bug from iteration_9 is fixed. However the endpoint still 500s with a NEW bug:
    stripe.checkout.Session.create() raises stripe._error.InvalidRequestError
    ("Invalid line_items[0]: the product tax code is missing ... Product tax code is
    required for Managed Payments, which is enabled by default on your account.") because
    routers/billing.py does not set a product tax_code nor pass
    managed_payments={"enabled": False} on the session it creates. See backend logs:
    stripe._error.InvalidRequestError on POST /api/billing/checkout.
    """
    token = _member_token()
    headers = {"Authorization": f"Bearer {token}"}
    r = client.post(
        "/billing/checkout",
        headers=headers,
        json={"origin_url": "https://example.com"},
    )
    assert r.status_code == 200, (
        f"expected 200 with checkout.stripe.com URL, got {r.status_code}: {r.text} "
        "(likely missing product tax_code / Managed Payments not disabled on the "
        "checkout.Session.create call in routers/billing.py)"
    )
    body = r.json()
    assert "checkout.stripe.com" in body.get("checkout_url", ""), body
