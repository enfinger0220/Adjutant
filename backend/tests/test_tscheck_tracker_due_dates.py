"""Criterion: Add Marines manually and see computed due dates.

NAM lead=60: end_of_tour=today+70 -> due=today+10 -> within 30 days -> bucket due_soon.
MSM lead=90: end_of_tour=today+60 -> due=today-30 -> bucket overdue.
NAM lead=60: end_of_tour=today+200 -> due=today+140 -> bucket upcoming.
"""
import json
from datetime import date, timedelta

import pytest


def _headers():
    tokens = json.load(open("/tmp/tokens.json"))
    return {"Authorization": f"Bearer {tokens['admin']['token']}"}


@pytest.fixture
def auth_headers():
    return _headers()


def test_add_marine_computes_due_date_due_soon(client, auth_headers):
    eot = (date.today() + timedelta(days=70)).isoformat()
    body = {"rank": "Sgt", "name": "tscheck-DueSoon Doe", "unit": "1st Bn", "award": "nam", "end_of_tour": eot}
    r = client.post("/tracker", json=body, headers=auth_headers)
    assert r.status_code == 200, r.text
    data = r.json()
    item = next(i for i in data["items"] if i["name"] == "tscheck-DueSoon Doe")
    expected_due = (date.today() + timedelta(days=70) - timedelta(days=60)).isoformat()
    assert item["due_date"] == expected_due, item
    assert item["bucket"] == "due_soon", item
    client.delete(f"/tracker/{item['id']}", headers=auth_headers)


def test_add_marine_computes_due_date_overdue(client, auth_headers):
    eot = (date.today() + timedelta(days=60)).isoformat()
    body = {"rank": "Cpl", "name": "tscheck-Overdue Doe", "unit": "1st Bn", "award": "msm", "end_of_tour": eot}
    r = client.post("/tracker", json=body, headers=auth_headers)
    assert r.status_code == 200, r.text
    data = r.json()
    item = next(i for i in data["items"] if i["name"] == "tscheck-Overdue Doe")
    assert item["bucket"] == "overdue", item
    client.delete(f"/tracker/{item['id']}", headers=auth_headers)


def test_add_marine_computes_due_date_upcoming(client, auth_headers):
    eot = (date.today() + timedelta(days=200)).isoformat()
    body = {"rank": "LCpl", "name": "tscheck-Upcoming Doe", "unit": "1st Bn", "award": "nam", "end_of_tour": eot}
    r = client.post("/tracker", json=body, headers=auth_headers)
    assert r.status_code == 200, r.text
    data = r.json()
    item = next(i for i in data["items"] if i["name"] == "tscheck-Upcoming Doe")
    assert item["bucket"] == "upcoming", item
    client.delete(f"/tracker/{item['id']}", headers=auth_headers)
