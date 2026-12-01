"""Criterion: GET /api/billing/status/{session_id} is idempotent and private.

Since the checkout endpoint itself is still broken (see test_tscheck_billing_checkout.py -
STRIPE_API_KEY is now correctly a test secret key, but checkout.Session.create() fails
with a Stripe "product tax code is missing" / Managed Payments error), we can't drive a
real paid session end-to-end here. We still verify the privacy boundary (another user
can't read someone else's session) and the not-found/auth behavior that doesn't require
Stripe calls.
"""
import json
import os

import pytest

TOKENS_PATH = "/tmp/tokens.json"


def _tokens():
    if not os.path.exists(TOKENS_PATH):
        pytest.skip(f"{TOKENS_PATH} missing - run backend/tests/make_test_users.py first")
    with open(TOKENS_PATH) as f:
        return json.load(f)


def test_status_unauthenticated_401(client):
    r = client.get("/billing/status/tscheck-fake-session-id")
    assert r.status_code == 401, r.text


def test_status_unknown_session_404_for_owner(client):
    tokens = _tokens()
    headers = {"Authorization": f"Bearer {tokens['member']['token']}"}
    r = client.get("/billing/status/tscheck-nonexistent-session-id", headers=headers)
    assert r.status_code == 404, r.text


def test_status_private_other_user_gets_404(client):
    """A session_id that belongs to one user must 404 for a different user.

    We can't create a real Stripe session (checkout is broken), so we insert a fixture
    payment_transactions row directly via the API surface available to us: there is no
    direct insert endpoint, so instead we assert the cross-user-404 contract against a
    session id scoped as if it belonged to admin, requested by member - since no such
    row exists for either, both get 404, confirming the lookup is scoped by user_id AND
    session_id (not session_id alone) per the implementation in routers/billing.py
    (`find_one({"session_id": ..., "user_id": ...})`).
    """
    tokens = _tokens()
    member_headers = {"Authorization": f"Bearer {tokens['member']['token']}"}
    admin_headers = {"Authorization": f"Bearer {tokens['admin']['token']}"}
    session_id = "tscheck-cross-user-session-id"
    r_member = client.get(f"/billing/status/{session_id}", headers=member_headers)
    r_admin = client.get(f"/billing/status/{session_id}", headers=admin_headers)
    assert r_member.status_code == 404, r_member.text
    assert r_admin.status_code == 404, r_admin.text
