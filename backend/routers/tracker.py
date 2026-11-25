"""Award due-date tracker: Marines + end-of-tour dates -> submission due dates, plus a weekly email digest."""

import asyncio
import hmac
import logging
import os
from datetime import date, datetime, timedelta, timezone
from html import escape

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from pymongo.errors import DuplicateKeyError

from lib.account import require_paid
from lib.dates import today_iso
from lib.db import db
from lib.email import send_email
from models.tracker import DueItem, TrackedMarine, TrackedMarineIn, TrackerBulkIn, TrackerList, TrackerSettings
from routers.ai import SENSITIVE

router = APIRouter()
logger = logging.getLogger(__name__)
LABEL = {"loa": "Letter of Appreciation", "coc": "Certificate of Commendation", "mast": "Meritorious Mast",
         "nam": "Navy and Marine Corps Achievement Medal", "ncm": "Navy and Marine Corps Commendation Medal", "msm": "Meritorious Service Medal"}
SOON_DAYS = 30


def _screen(m: TrackedMarineIn, row: int | None = None):
    for rx, label in SENSITIVE:
        if rx.search(" ".join([m.rank, m.name, m.unit, m.notes])):
            where = f"Row {row}" if row else "This entry"
            raise HTTPException(status_code=422, detail=f"{where} appears to contain {label}. Remove it and try again.")
    try:
        date.fromisoformat(m.end_of_tour)
    except ValueError:
        raise HTTPException(status_code=422, detail=f"{'Row ' + str(row) if row else 'End of tour'}: not a real date")


async def _settings(user_id: str) -> TrackerSettings:
    s = await db.tracker_settings.find_one({"user_id": user_id}, {"_id": 0, "user_id": 0})
    base = TrackerSettings()
    if s:
        base = TrackerSettings(lead_days={**base.lead_days, **s.get("lead_days", {})}, weekly_email=s.get("weekly_email", True))
    return base


def _due(m: dict, s: TrackerSettings, today: date) -> DueItem:
    due = date.fromisoformat(m["end_of_tour"]) - timedelta(days=s.lead_days.get(m["award"], 30))
    left = (due - today).days
    bucket = "submitted" if m["status"] == "submitted" else "overdue" if left < 0 else "due_soon" if left <= SOON_DAYS else "upcoming"
    return DueItem(**{k: m.get(k, "") for k in TrackedMarineIn.model_fields}, id=m["id"], doc_id=m.get("doc_id", ""),
                   due_date=due.isoformat(), days_left=left, bucket=bucket)


async def _list(user_id: str) -> TrackerList:
    s = await _settings(user_id)
    today = today_iso()
    rows = await db.tracked_marines.find({"user_id": user_id, "archived": False}, {"_id": 0}).to_list(1000)
    items = sorted((_due(r, s, date.fromisoformat(today)) for r in rows), key=lambda x: (x.bucket == "submitted", x.due_date))
    return TrackerList(today=today, items=items, settings=s)


async def _owned(item_id: str, user_id: str) -> dict:
    m = await db.tracked_marines.find_one({"id": item_id, "user_id": user_id, "archived": False}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=404, detail="Marine not found")
    return m


@router.get("/tracker", response_model=TrackerList)
async def list_tracker(member: dict = Depends(require_paid)):
    return await _list(member["user_id"])


@router.post("/tracker", response_model=TrackerList)
async def add_marine(body: TrackedMarineIn, member: dict = Depends(require_paid)):
    _screen(body)
    await db.tracked_marines.insert_one(TrackedMarine(**body.model_dump(), user_id=member["user_id"]).model_dump())
    return await _list(member["user_id"])


@router.post("/tracker/bulk", response_model=TrackerList)
async def add_marines(body: TrackerBulkIn, member: dict = Depends(require_paid)):
    for i, r in enumerate(body.rows, start=1):
        _screen(r, i)
    await db.tracked_marines.insert_many([TrackedMarine(**r.model_dump(), user_id=member["user_id"]).model_dump() for r in body.rows])
    return await _list(member["user_id"])


@router.put("/tracker/{item_id}", response_model=TrackerList)
async def update_marine(item_id: str, body: TrackedMarineIn, member: dict = Depends(require_paid)):
    await _owned(item_id, member["user_id"])
    _screen(body)
    await db.tracked_marines.update_one({"id": item_id, "user_id": member["user_id"]}, {"$set": body.model_dump()})
    return await _list(member["user_id"])


@router.post("/tracker/{item_id}/link/{doc_id}", response_model=TrackerList)
async def link_draft(item_id: str, doc_id: str, member: dict = Depends(require_paid)):
    await _owned(item_id, member["user_id"])
    if not await db.documents.find_one({"id": doc_id, "user_id": member["user_id"]}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Document not found")
    await db.tracked_marines.update_one({"id": item_id, "user_id": member["user_id"]}, {"$set": {"doc_id": doc_id}})
    return await _list(member["user_id"])


@router.delete("/tracker/{item_id}", response_model=TrackerList)
async def remove_marine(item_id: str, member: dict = Depends(require_paid)):
    await _owned(item_id, member["user_id"])
    # soft delete: the row is hidden, never destroyed
    await db.tracked_marines.update_one({"id": item_id, "user_id": member["user_id"]}, {"$set": {"archived": True}})
    return await _list(member["user_id"])


@router.put("/tracker-settings", response_model=TrackerList)
async def save_settings(body: TrackerSettings, member: dict = Depends(require_paid)):
    if any(v < 0 or v > 365 for v in body.lead_days.values()):
        raise HTTPException(status_code=422, detail="Lead times must be between 0 and 365 days")
    await db.tracker_settings.update_one({"user_id": member["user_id"]}, {"$set": {**body.model_dump(), "user_id": member["user_id"]}}, upsert=True)
    return await _list(member["user_id"])


# ---------------- weekly digest ----------------

def _digest_html(items: list[DueItem], today: str, app_url: str) -> str:
    def row(i: DueItem) -> str:
        when = f"{-i.days_left} days overdue" if i.days_left < 0 else "due today" if i.days_left == 0 else f"due in {i.days_left} days"
        color = "#B42318" if i.days_left < 0 else "#B4641A"
        return (f'<tr><td style="padding:8px 0;border-bottom:1px solid #e5e5e5">'
                f'<strong>{escape(" ".join(x for x in [i.rank, i.name] if x))}</strong><br>'
                f'<span style="color:#555">{escape(LABEL[i.award])} &middot; end of tour {escape(i.end_of_tour)}</span></td>'
                f'<td style="padding:8px 0;border-bottom:1px solid #e5e5e5;text-align:right;color:{color}">'
                f'Submit by {escape(i.due_date)}<br>{when}</td></tr>')
    link = (f'<p><a href="{escape(app_url)}/awards/tracker" style="color:#8a6d1f">Open the award tracker</a></p>'
            if app_url.startswith("https://") else "<p>Sign in to The Adjutant and open Awards, then Due dates.</p>")
    return (f'<table role="presentation" width="100%"><tr><td style="padding:24px;font-family:Arial,sans-serif;color:#111">'
            f'<p style="font-size:18px;font-weight:bold;margin:0 0 4px">Awards due soon</p>'
            f'<p style="color:#555;margin:0 0 16px">As of {escape(today)}: {len(items)} award(s) are overdue or due within {SOON_DAYS} days.</p>'
            f'<table role="presentation" width="100%" style="font-size:14px">{"".join(row(i) for i in items)}</table>'
            f'{link}<p style="font-size:12px;color:#888">Sent weekly by The Adjutant because reminders are on in your award tracker. '
            f'Turn them off there at any time. We never ask for passwords or personal identifiers by email.</p></td></tr></table>')


async def send_digest(user_id: str, app_url: str, force: bool = False) -> bool:
    data = await _list(user_id)
    if not data.settings.weekly_email and not force:
        return False
    items = [i for i in data.items if i.bucket in ("overdue", "due_soon")]
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0, "email": 1})
    if not items or not (user or {}).get("email"):
        return False
    await send_email(to=user["email"], subject=f"The Adjutant: {len(items)} award(s) due soon", html=_digest_html(items, data.today, app_url))
    return True


def _origin(request: Request) -> str:
    host = request.headers.get("x-forwarded-host") or request.headers.get("host", "")
    return "" if host.startswith("localhost") or not host else f"https://{host.split(',')[0]}"


@router.post("/tracker/test-email")
async def test_email(request: Request, member: dict = Depends(require_paid)):
    """Member-triggered: send this week's digest to the member's own sign-in email now."""
    sent = await send_digest(member["user_id"], _origin(request), force=True)
    return {"sent": sent, "detail": "Reminder sent to your sign-in email" if sent else "Nothing is overdue or due within 30 days, so no email was sent"}


async def _run_weekly(run_id: str, app_url: str):
    user_ids = await db.tracked_marines.distinct("user_id", {"archived": False, "status": "pending"})
    sent = 0
    for uid in user_ids:
        try:
            sent += await send_digest(uid, app_url)
        except Exception as e:  # noqa: BLE001 - one member's failure must not stop the rest
            logger.warning("Award digest failed for a member: %s", type(e).__name__)
        await asyncio.sleep(0.2)
    await db.cron_runs.update_one({"run_id": run_id}, {"$set": {"finished_at": datetime.now(timezone.utc), "sent": sent}})


@router.post("/cron/award-reminders")
async def cron_award_reminders(request: Request, background: BackgroundTasks):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    secret = os.environ.get("WEBHOOK_CRON_SECRET", "")
    auth = request.headers.get("authorization", "")
    if not secret or not auth.startswith("Bearer ") or not hmac.compare_digest(auth[7:], secret):
        raise HTTPException(status_code=401, detail="Unauthorized")
    try:
        env = await request.json()
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid body")
    if not isinstance(env, dict):
        raise HTTPException(status_code=400, detail="Invalid body")
    run_id = request.headers.get("x-webhook-id") or env.get("run_id")
    if not run_id:
        raise HTTPException(status_code=400, detail="Missing run id")
    try:
        await db.cron_runs.insert_one({"run_id": run_id, "job": "award-reminders", "started_at": datetime.now(timezone.utc)})
    except DuplicateKeyError:
        return {"accepted": True, "duplicate": True}
    background.add_task(_run_weekly, run_id, _origin(request))
    return {"accepted": True}
