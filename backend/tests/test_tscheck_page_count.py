"""Criterion: one-page warning uses POST /api/documents/page-count -> {pages}."""


def _info_doc(discussion: str) -> dict:
    # paragraphs mirror what the frontend's composeInfo() would build before saving -
    # the backend page-count renderer walks `paragraphs`, not the raw `info` object.
    return {
        "doc_type": "info_paper",
        "title": "tscheck-info-page-count",
        "subject": "Tscheck info paper",
        "info": {
            "purpose": "Testing page count",
            "key_points": ["point one"],
            "discussion": discussion,
            "way_ahead": "none",
        },
        "paragraphs": [
            {"id": "1", "level": 0, "text": "PURPOSE: Testing page count"},
            {"id": "2", "level": 0, "text": "KEY POINTS: point one"},
            {"id": "3", "level": 0, "text": f"DISCUSSION: {discussion}"},
            {"id": "4", "level": 0, "text": "WAY AHEAD: none"},
        ],
    }


def test_page_count_short_doc_is_one_page(client):
    r = client.post("/documents/page-count", json=_info_doc("A short discussion paragraph."))
    assert r.status_code == 200, r.text
    assert r.json()["pages"] == 1


def test_page_count_long_discussion_runs_multiple_pages(client):
    long_discussion = " ".join(["This is a long discussion sentence padded for length."] * 900)
    r = client.post("/documents/page-count", json=_info_doc(long_discussion))
    assert r.status_code == 200, r.text
    pages = r.json()["pages"]
    assert pages >= 2, f"expected a long discussion to overflow to >=2 pages, got {pages}"
