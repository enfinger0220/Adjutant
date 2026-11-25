"""Criterion: CSV import -> POST /api/tracker/bulk; SSN-like value in a row -> 422."""
import json

import pytest


@pytest.fixture
def auth_headers():
    tokens = json.load(open("/tmp/tokens.json"))
    return {"Authorization": f"Bearer {tokens['admin']['token']}"}


def test_bulk_rejects_ssn_like_value(client, auth_headers):
    rows = [
        {"rank": "Sgt", "name": "tscheck-bulk-clean", "unit": "1st Bn", "award": "nam", "end_of_tour": "2026-06-01"},
        {"rank": "Cpl", "name": "tscheck-bulk-ssn", "unit": "123-45-6789", "award": "nam", "end_of_tour": "2026-06-01"},
    ]
    r = client.post("/tracker/bulk", json={"rows": rows}, headers=auth_headers)
    assert r.status_code == 422, r.text
    assert "Row 2" in r.json()["detail"] and "Social Security" in r.json()["detail"], r.text


def test_bulk_adds_valid_rows(client, auth_headers):
    rows = [
        {"rank": "Sgt", "name": "tscheck-bulk-ok-1", "unit": "1st Bn", "award": "nam", "end_of_tour": "2026-06-01"},
        {"rank": "Cpl", "name": "tscheck-bulk-ok-2", "unit": "1st Bn", "award": "ncm", "end_of_tour": "2026-07-01"},
    ]
    r = client.post("/tracker/bulk", json={"rows": rows}, headers=auth_headers)
    assert r.status_code == 200, r.text
    data = r.json()
    names = {i["name"] for i in data["items"]}
    assert "tscheck-bulk-ok-1" in names and "tscheck-bulk-ok-2" in names
    for i in data["items"]:
        if i["name"] in ("tscheck-bulk-ok-1", "tscheck-bulk-ok-2"):
            client.delete(f"/tracker/{i['id']}", headers=auth_headers)
