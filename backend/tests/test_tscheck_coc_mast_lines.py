"""Criterion: Cert Comm (coc) and Meritorious Mast (mast) use line limits, not char limits.

coc limit 10 lines (ALL CAPS, landscape), mast 14 lines; /api/awards/check reports
`lines` and blocks (ok=False) when over.
"""


def _award_doc(kind: str, citation: str) -> dict:
    return {
        "doc_type": "award",
        "title": f"tscheck-{kind}-lines",
        "award": {"kind": kind, "rank": "CPL", "name": "TEST_Tscheck", "unit": "tscheck unit", "citation": citation},
    }


def test_coc_blocks_over_ten_lines(client):
    # coc wraps at 90 chars/line; >900 chars of word-wrapped text -> >10 lines
    citation = " ".join(["word"] * 300)  # ~1500 chars
    r = client.post("/awards/check", json=_award_doc("coc", citation))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["lines"] is not None and body["lines"] > 10, body
    assert body["ok"] is False, body


def test_coc_ok_within_ten_lines(client):
    citation = "A short citation that easily fits within ten lines."
    r = client.post("/awards/check", json=_award_doc("coc", citation))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["lines"] is not None and body["lines"] <= 10
    assert body["ok"] is True, body


def test_mast_blocks_over_fourteen_lines(client):
    # mast wraps at 65 chars/line; >910 chars of word-wrapped text -> >14 lines
    citation = " ".join(["word"] * 300)  # ~1500 chars
    r = client.post("/awards/check", json=_award_doc("mast", citation))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["lines"] is not None and body["lines"] > 14, body
    assert body["ok"] is False, body
