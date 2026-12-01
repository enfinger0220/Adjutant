"""Criterion: An unpaid, non-admin member is gated (402) on member-only endpoints,
while an admin (who bypasses the paywall) is not.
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


def test_unpaid_member_blocked_from_redpen_markup_402(client):
    tokens = _tokens()
    headers = {"Authorization": f"Bearer {tokens['member']['token']}"}
    r = client.post("/redpen/docx/markup", headers=headers)
    assert r.status_code == 402, r.text
    assert "membership" in r.text.lower() or "required" in r.text.lower()


def test_unpaid_member_membership_status_not_active(client):
    tokens = _tokens()
    headers = {"Authorization": f"Bearer {tokens['member']['token']}"}
    r = client.get("/billing/membership", headers=headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["active"] is False, body
    assert body["status"] != "lifetime", body


def test_admin_bypasses_paywall(client):
    tokens = _tokens()
    headers = {"Authorization": f"Bearer {tokens['admin']['token']}"}
    r = client.get("/billing/membership", headers=headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["active"] is True, body
