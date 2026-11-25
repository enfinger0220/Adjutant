"""Criterion: Weekly reminder email.

POST /api/tracker/test-email (signed in) -> {sent: bool}.
POST /api/cron/award-reminders without Bearer -> 401; with Bearer WEBHOOK_CRON_SECRET + new X-Webhook-Id -> 200 {accepted:true}; same id again -> {duplicate:true}.
"""
import json
import os
import uuid

import pytest
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
CRON_SECRET = os.environ["WEBHOOK_CRON_SECRET"]


@pytest.fixture
def auth_headers():
    tokens = json.load(open("/tmp/tokens.json"))
    return {"Authorization": f"Bearer {tokens['admin']['token']}"}


def test_test_email_endpoint(client, auth_headers):
    # ensure at least one overdue item exists so sent=true is exercised
    from datetime import date, timedelta
    eot = (date.today() + timedelta(days=10)).isoformat()
    add = client.post("/tracker", json={"rank": "Sgt", "name": "tscheck-email-trigger", "unit": "1st Bn",
                                          "award": "msm", "end_of_tour": eot}, headers=auth_headers)
    assert add.status_code == 200, add.text
    item = next(i for i in add.json()["items"] if i["name"] == "tscheck-email-trigger")
    try:
        r = client.post("/tracker/test-email", headers=auth_headers)
        assert r.status_code == 200, r.text
        body = r.json()
        assert "sent" in body and isinstance(body["sent"], bool)
        assert body["sent"] is True, body  # overdue/due-soon item exists -> should send
    finally:
        client.delete(f"/tracker/{item['id']}", headers=auth_headers)


def test_cron_requires_bearer(client):
    r = client.post("/cron/award-reminders", json={}, headers={"X-Webhook-Id": str(uuid.uuid4())})
    assert r.status_code == 401, r.text


def test_cron_accepts_and_dedupes(client):
    webhook_id = f"tscheck-{uuid.uuid4()}"
    headers = {"Authorization": f"Bearer {CRON_SECRET}", "X-Webhook-Id": webhook_id}
    r1 = client.post("/cron/award-reminders", json={}, headers=headers)
    assert r1.status_code == 200, r1.text
    assert r1.json().get("accepted") is True, r1.text
    r2 = client.post("/cron/award-reminders", json={}, headers=headers)
    assert r2.status_code == 200, r2.text
    assert r2.json().get("duplicate") is True, r2.text
