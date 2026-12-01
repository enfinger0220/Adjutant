"""Criteria: shared unit letterheads.
- A creates a unit, becomes unit admin, adds member B by email.
- B (member, no prior admin control) can publish a letterhead; first published becomes unit default.
- B cannot add members or set default (403); A can set default.
- Unpublish by a non-publisher non-admin -> 403.
- C (not a member) gets 404 on unit actions and does not see the unit in GET /api/units.
- Unauthenticated GET /api/units -> 401.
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


@pytest.fixture
def unit(client):
    """Creates a unit as A, adds B as a member. Yields (unit_id, headers_a, headers_b, headers_c).
    Archives (soft-deletes) the unit it created on teardown so A's 10-unit admin cap doesn't fill up
    across reruns - archived units are excluded from the cap count and from visibility."""
    toks = _tokens()
    ha, hb, hc = _hdr(toks["a"]["token"]), _hdr(toks["b"]["token"]), _hdr(toks["c"]["token"])
    # defensive: archive any leftover tscheck units from previous interrupted runs before creating a new one
    existing = client.get("/units", headers=ha).json()
    for x in existing:
        if x["name"] == "tscheck Unit" and x["is_admin"]:
            client.delete(f"/units/{x['id']}", headers=ha)
    r = client.post("/units", headers=ha, json={"name": "tscheck Unit"})
    assert r.status_code == 200, r.text
    units = r.json()
    u = next(x for x in units if x["name"] == "tscheck Unit" and x["is_admin"])
    uid = u["id"]
    r2 = client.post(f"/units/{uid}/members", headers=ha, json={"email": toks["b"]["email"]})
    assert r2.status_code == 200, r2.text
    yield uid, ha, hb, hc, toks
    client.delete(f"/units/{uid}", headers=ha)


def test_unauthenticated_list_units_401(client):
    r = client.get("/units")
    assert r.status_code == 401, r.text


def test_create_unit_shows_admin_and_member_sees_it(client, unit):
    uid, ha, hb, hc, toks = unit
    r = client.get("/units", headers=ha)
    assert r.status_code == 200
    mine = next(x for x in r.json() if x["id"] == uid)
    assert mine["is_admin"] is True

    rb = client.get("/units", headers=hb)
    assert rb.status_code == 200
    seen = next((x for x in rb.json() if x["id"] == uid), None)
    assert seen is not None, "member B should see the unit after being added by email"
    assert seen["is_admin"] is False


def test_member_can_publish_becomes_default_but_not_add_member_or_set_default(client, unit):
    uid, ha, hb, hc, toks = unit

    # B cannot add members
    r_add = client.post(f"/units/{uid}/members", headers=hb, json={"email": "tscheck-random@example.com"})
    assert r_add.status_code == 403, r_add.text

    # B publishes a letterhead
    r_pub = client.post(
        f"/units/{uid}/letterheads", headers=hb,
        json={"name": "tscheck-lh-b", "service": "USMC", "lines": ["TSCHECK UNIT", "TSCHECK ADDRESS"]},
    )
    assert r_pub.status_code == 200, r_pub.text
    u = next(x for x in r_pub.json() if x["id"] == uid)
    lh = next(x for x in u["letterheads"] if x["name"] == "tscheck-lh-b")
    assert u["default_letterhead_id"] == lh["id"], "first published letterhead should become unit default"

    # B cannot set default
    r_def = client.put(f"/units/{uid}/letterheads/{lh['id']}/default", headers=hb)
    assert r_def.status_code == 403, r_def.text

    # A (admin) publishes a second one and can make it default
    r_pub2 = client.post(
        f"/units/{uid}/letterheads", headers=ha,
        json={"name": "tscheck-lh-a", "service": "USMC", "lines": ["TSCHECK UNIT 2"]},
    )
    assert r_pub2.status_code == 200, r_pub2.text
    u2 = next(x for x in r_pub2.json() if x["id"] == uid)
    lh2 = next(x for x in u2["letterheads"] if x["name"] == "tscheck-lh-a")
    r_def2 = client.put(f"/units/{uid}/letterheads/{lh2['id']}/default", headers=ha)
    assert r_def2.status_code == 200, r_def2.text
    u3 = next(x for x in r_def2.json() if x["id"] == uid)
    assert u3["default_letterhead_id"] == lh2["id"]

    # unpublish by a non-publisher non-admin -> 403; B is neither admin nor publisher of lh2
    r_unpub = client.delete(f"/units/{uid}/letterheads/{lh2['id']}", headers=hb)
    assert r_unpub.status_code == 403, r_unpub.text

    # cleanup: admin removes the fixtures it published
    client.delete(f"/units/{uid}/letterheads/{lh['id']}", headers=ha)
    client.delete(f"/units/{uid}/letterheads/{lh2['id']}", headers=ha)


def test_member_can_leave_unit(client, unit):
    uid, ha, hb, hc, toks = unit
    r = client.delete(f"/units/{uid}/members/me", headers=hb)
    assert r.status_code == 200, r.text
    # B is no longer a member, so the unit (private) no longer appears in B's own list
    assert all(x["id"] != uid for x in r.json())
    # confirm from A's admin view that B's email was removed from member_emails
    ra = client.get("/units", headers=ha)
    u = next(x for x in ra.json() if x["id"] == uid)
    assert toks["b"]["email"] not in u["member_emails"]


def test_non_member_c_gets_404_and_cannot_list(client, unit):
    uid, ha, hb, hc, toks = unit
    r_pub = client.post(
        f"/units/{uid}/letterheads", headers=hc,
        json={"name": "tscheck-lh-c", "lines": ["X"]},
    )
    assert r_pub.status_code == 404, r_pub.text

    r_list = client.get("/units", headers=hc)
    assert r_list.status_code == 200
    assert all(x["id"] != uid for x in r_list.json()), "non-member C should not see the private unit"
