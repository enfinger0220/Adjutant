"""Criterion: API auth - GET /api/tracker unauthenticated -> 401."""


def test_tracker_requires_auth(client):
    r = client.get("/tracker")
    assert r.status_code == 401, r.text
