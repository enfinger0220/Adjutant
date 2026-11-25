"""Criterion: /api/awards/limits returns 5 entries with limits/sources (awards hub)."""


def test_awards_limits_returns_five_kinds(client):
    r = client.get("/awards/limits")
    assert r.status_code == 200, r.text
    data = r.json()
    assert len(data) == 5, f"expected 5 award kinds, got {len(data)}: {data}"
    kinds = {d["kind"] for d in data}
    assert kinds == {"coc", "mast", "nam", "ncm", "msm"}
    for d in data:
        assert d.get("source"), f"missing source for {d['kind']}"
        assert d.get("rule"), f"missing rule for {d['kind']}"
