"""Criteria: personal signer profiles are private per user, apply to a signature block, and screen SSN-like names.
GET /api/me/signers requires auth; a saved signer for user A does not show up in user B's list.
POST with an SSN-like name -> 422.
"""
import json
import os

import pytest

TOKENS_PATH = "/tmp/unit_tokens.json"


def _tokens():
    if not os.path.exists(TOKENS_PATH):
        pytest.skip(f"{TOKENS_PATH} missing - run backend/tests/make_unit_test_users.py first")
    with open(TOKENS_PATH) as f:
        return json.load(f)


def _hdr(tok):
    return {"Authorization": f"Bearer {tok}"}


def test_list_signers_requires_auth(client):
    r = client.get("/me/signers")
    assert r.status_code == 401, r.text


def test_add_signer_apply_and_private_per_user(client):
    toks = _tokens()
    ha, hb = _hdr(toks["a"]["token"]), _hdr(toks["b"]["token"])

    r = client.post(
        "/me/signers", headers=ha,
        json={"label": "tscheck-CO", "name": "J. A. SMITH", "title": "Commanding Officer", "by_direction": False},
    )
    assert r.status_code == 200, r.text
    signer = next(x for x in r.json() if x["label"] == "tscheck-CO")
    assert signer["name"] == "J. A. SMITH"

    # second signer with by_direction
    r2 = client.post(
        "/me/signers", headers=ha,
        json={"label": "tscheck-XO BD", "name": "R. B. JONES", "title": "Executive Officer", "by_direction": True},
    )
    assert r2.status_code == 200, r2.text
    signer2 = next(x for x in r2.json() if x["label"] == "tscheck-XO BD")
    assert signer2["by_direction"] is True

    try:
        # private per user: B's list must not contain A's signers
        rb = client.get("/me/signers", headers=hb)
        assert rb.status_code == 200
        labels_b = [x["label"] for x in rb.json()]
        assert "tscheck-CO" not in labels_b
        assert "tscheck-XO BD" not in labels_b

        # A's own list has them
        ra = client.get("/me/signers", headers=ha)
        labels_a = [x["label"] for x in ra.json()]
        assert "tscheck-CO" in labels_a and "tscheck-XO BD" in labels_a
    finally:
        client.delete(f"/me/signers/{signer['id']}", headers=ha)
        client.delete(f"/me/signers/{signer2['id']}", headers=ha)


def test_remove_signer_works(client):
    toks = _tokens()
    ha = _hdr(toks["a"]["token"])
    r = client.post("/me/signers", headers=ha, json={"label": "tscheck-remove-me", "name": "A. REMOVER", "title": ""})
    assert r.status_code == 200, r.text
    sid = next(x for x in r.json() if x["label"] == "tscheck-remove-me")["id"]
    r2 = client.delete(f"/me/signers/{sid}", headers=ha)
    assert r2.status_code == 200
    assert all(x["id"] != sid for x in r2.json())


def test_ssn_like_name_rejected_422(client):
    toks = _tokens()
    ha = _hdr(toks["a"]["token"])
    r = client.post(
        "/me/signers", headers=ha,
        json={"label": "tscheck-ssn-signer", "name": "123-45-6789", "title": ""},
    )
    assert r.status_code == 422, r.text
