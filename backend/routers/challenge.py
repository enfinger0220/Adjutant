"""Daily "Spot the Formatting Error" challenge. Fictional training letters are generated
deterministically from today's date: three real errors are injected, decoy statements
describe errors that were NOT injected. Streaks/badges are kept for paid members."""

import random
from datetime import date, datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from clerk_auth import require_user
from lib.account import current_member, is_paid, require_paid
from lib.dates import today_iso
from lib.db import db

router = APIRouter()

BASE = {
    "letterhead": ["UNITED STATES MARINE CORPS", "TRAINING COMPANY (FICTIONAL)", "EXAMPLE BASE, ANYWHERE 00000"],
    "ssic": "1500", "code": "S-3", "date": "5 Jan 26",
    "from": "Lance Corporal A. B. Example", "to": "Commanding Officer, Training Company (Fictional)",
    "via": ["Platoon Commander", "Company First Sergeant"],
    "subj": "REQUEST FOR CHANGE OF SCHOOL REPORTING DATE",
    "refs": ["MCO 1500.00 (FICTIONAL TRAINING ORDER)"], "encl": ["Course schedule (fictional)"],
    "paras": [(0, "1.", "Per reference (a), I request that my school reporting date be moved from 12 January to 9 March."),
              (1, "a.", "The current date conflicts with a previously scheduled unit commitment."),
              (1, "b.", "The March class has open seats, as shown in enclosure (1)."),
              (0, "2.", "The point of contact for this request is the undersigned.")],
    "sig": "A. B. EXAMPLE",
}

# id -> (statement shown to user, explanation, rule, mutate)
def _m_subj_case(l): l["subj"] = l["subj"].title()
def _m_subj_punct(l): l["subj"] += "."
def _m_date(l): l["date"] = "January 5, 2026"
def _m_ssic(l): l["ssic"] = "150"
def _m_via(l): l["via_unnumbered"] = True
def _m_single(l): l["paras"] = [(1, "a.", "The current date conflicts with a unit commitment; the March class has open seats, as shown in enclosure (1).") if p[1] == "a." else p for p in l["paras"] if p[1] != "b."]
def _m_skip(l): l["paras"] = [(0, "3." if p[1] == "2." else p[1], p[2]) if p[1] == "2." else p for p in l["paras"]]
def _m_sig(l): l["sig"] = "A. B. Example"
def _m_ref_uncited(l): l["paras"][0] = (0, "1.", "I request that my school reporting date be moved from 12 January to 9 March.")
def _m_encl_unlisted(l): l["encl"] = []

POOL = {
    "subj_case": ("The subject line is not in all capital letters.", "Subject lines are typed in ALL CAPS.", "R-SUBJ-01", _m_subj_case),
    "subj_punct": ("The subject line ends with punctuation.", "Subject lines take no ending punctuation.", "R-SUBJ-01", _m_subj_punct),
    "date": ("The date is not in day-month-year abbreviated form.", "Naval letters use the form 5 Jan 26.", "R-DATE-01", _m_date),
    "ssic": ("The SSIC is not a valid 4- or 5-digit code.", "SSICs are 4 or 5 digits from SECNAV M-5210.2.", "R-SSIC-01", _m_ssic),
    "via": ("Multiple Via addressees are not numbered.", "Two or more Via addressees are numbered (1), (2).", "R-VIA-01", _m_via),
    "single": ("Paragraph 1 is subdivided into a single subparagraph.", "An \"a.\" requires a \"b.\".", "R-PARA-01", _m_single),
    "skip": ("Paragraph numbering skips a number.", "Main paragraphs run 1., 2., 3. without gaps.", "R-PARA-01", _m_skip),
    "sig": ("The signer's name is not in capital letters.", "The signer's name is typed in capital letters.", "R-SIG-01", _m_sig),
    "ref_uncited": ("Reference (a) is listed but never cited in the body.", "Each reference should be cited in the text.", "R-REF-01", _m_ref_uncited),
    "encl_unlisted": ("The body cites an enclosure that is not listed.", "Every cited enclosure must appear on the Encl line.", "R-ENCL-01", _m_encl_unlisted),
}
BADGES = [("Naval Letter Apprentice", "Complete your first daily challenge", lambda s: s["total"] >= 1),
          ("Professional Correspondent", "Reach a 3-day streak", lambda s: s["best"] >= 3),
          ("Formatting Specialist", "Earn 5 perfect scores", lambda s: s["perfect"] >= 5),
          ("Adjutant Mastery", "Reach a 7-day streak", lambda s: s["best"] >= 7)]


def _build(day: str):
    rng = random.Random(f"adjutant-{day}")
    keys = sorted(POOL)
    errors = rng.sample(keys, 3)
    decoys = rng.sample([k for k in keys if k not in errors and not (k == "skip" and "single" in errors)], 3)
    l = {k: (list(v) if isinstance(v, list) else v) for k, v in BASE.items()}
    l["paras"] = list(BASE["paras"])
    for e in errors:
        POOL[e][3](l)
    lines = [*l["letterhead"], "", *[" " * 48 + x for x in (l["ssic"], l["code"], l["date"])], "",
             f"From:  {l['from']}", f"To:    {l['to']}"]
    vias = l["via"] if l.get("via_unnumbered") else [f"({i + 1}) {v}" for i, v in enumerate(l["via"])]
    lines += [f"Via:   {vias[0]}"] + [f"       {v}" for v in vias[1:]] + ["", f"Subj:  {l['subj']}", "", f"Ref:   (a) {l['refs'][0]}"]
    if l["encl"]:
        lines.append(f"Encl:  (1) {l['encl'][0]}")
    lines.append("")
    for lvl, n, t in l["paras"]:
        lines += [" " * (4 * lvl) + f"{n}  {t}", ""]
    lines += ["", "", " " * 40 + l["sig"]]
    statements = sorted(errors + decoys, key=lambda k: rng.random())
    return {"id": f"spot-{day}", "lines": lines, "statements": statements, "errors": set(errors)}


class Statement(BaseModel):
    id: str
    text: str


class Challenge(BaseModel):
    id: str
    day: str
    title: str
    lines: List[str]
    statements: List[Statement]


class SubmitIn(BaseModel):
    challenge_id: str
    selected: List[str]


class Feedback(BaseModel):
    id: str
    text: str
    is_error: bool
    selected: bool
    explanation: str
    rule: str


class Progress(BaseModel):
    tracked: bool
    streak: int = 0
    best_streak: int = 0
    total: int = 0
    perfect: int = 0
    today_done: bool = False
    badges: List[dict] = []


class Result(BaseModel):
    score: int
    total: int
    perfect: bool
    feedback: List[Feedback]
    progress: Progress


@router.get("/challenge/today", response_model=Challenge)
async def today():
    day = today_iso()
    c = _build(day)
    return Challenge(id=c["id"], day=day, title="Spot the Formatting Error (training exercise - intentionally incorrect)",
                     lines=c["lines"], statements=[Statement(id=s, text=POOL[s][0]) for s in c["statements"]])


async def _progress(user_id: str) -> Progress:
    rows = await db.challenge_attempts.find({"user_id": user_id}, {"_id": 0, "day": 1, "perfect": 1}).to_list(2000)
    days = sorted({r["day"] for r in rows})
    best = run = 0
    prev: Optional[date] = None
    for ds in days:
        d = date.fromisoformat(ds)
        run = run + 1 if prev and d - prev == timedelta(days=1) else 1
        best = max(best, run)
        prev = d
    t = date.fromisoformat(today_iso())
    streak = run if prev and (t - prev).days <= 1 else 0
    stats = {"total": len(days), "best": best, "perfect": sum(1 for r in rows if r.get("perfect"))}
    return Progress(tracked=True, streak=streak, best_streak=best, total=len(days), perfect=stats["perfect"],
                    today_done=today_iso() in days,
                    badges=[{"name": n, "requirement": req, "earned": f(stats)} for n, req, f in BADGES])


@router.post("/challenge/submit", response_model=Result)
async def submit(body: SubmitIn, request: Request):
    day = today_iso()
    c = _build(day)
    if body.challenge_id != c["id"]:
        raise HTTPException(status_code=409, detail="This challenge has expired - load today's challenge")
    sel = set(body.selected) & set(c["statements"])
    feedback = [Feedback(id=s, text=POOL[s][0], is_error=s in c["errors"], selected=s in sel, explanation=POOL[s][1], rule=POOL[s][2])
                for s in c["statements"]]
    score = sum(1 for f in feedback if f.is_error == f.selected)
    perfect = score == len(feedback)
    progress = Progress(tracked=False)
    if request.headers.get("authorization") or request.cookies.get("__session"):
        try:
            member = await current_member(require_user(request))
        except HTTPException:
            member = None
        if member and is_paid(member):
            await db.challenge_attempts.update_one({"user_id": member["user_id"], "day": day},
                                                   {"$setOnInsert": {"user_id": member["user_id"], "day": day, "challenge_id": c["id"], "score": score,
                                                                     "perfect": perfect, "at": datetime.now(timezone.utc)}}, upsert=True)
            progress = await _progress(member["user_id"])
    return Result(score=score, total=len(feedback), perfect=perfect, feedback=feedback, progress=progress)


@router.get("/challenge/progress", response_model=Progress)
async def progress(member: dict = Depends(require_paid)):
    return await _progress(member["user_id"])
