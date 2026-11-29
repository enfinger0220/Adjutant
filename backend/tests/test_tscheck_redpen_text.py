"""Criterion: Paste text tab.

POST /api/redpen/text runs with layout_checked=false (pasted text has no page layout,
so margin/font/position checks are skipped) and returns findings for a sample letter
with known content issues (lowercase subject, etc.).
"""


SAMPLE = """UNITED STATES MARINE CORPS
TRAINING COMPANY (FICTIONAL EXAMPLE)

1500
S-3
05 January 2026

From: Lance Corporal A. Example

To: Commanding Officer, Training Company
Via: Platoon Commander

Subj: request for change of school date.

Ref: (a) MCO 1500.52D

1. I request that my school seat be moved from January to March.
  a. The current date conflicts with a previously scheduled commitment.
2. This request is submitted through my chain of command.

Very respectfully,
LCpl A. Example"""


def test_redpen_text_layout_not_checked(client):
    r = client.post("/redpen/text", json={"text": SAMPLE})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["layout_checked"] is False, body
    assert body["summary"]["errors"] > 0 or body["summary"]["warnings"] > 0, body["summary"]
    # Layout checks (margins, fonts) must not appear when text has no page layout
    titles = " ".join(f["title"] for f in body["findings"])
    assert "margin" not in titles.lower()
