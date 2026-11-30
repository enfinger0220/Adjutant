from datetime import datetime, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
import uuid

from pydantic import BaseModel, Field

from lib.account import IN_ENV, RANK, ROLES, current_member, effective_role, is_paid, require_role
from lib.db import db
from lib.knowledge import DOC_TYPES, FAQS, GLOSSARY, KB_VERSION, PUBLICATIONS, RULES, SSIC, SSIC_KEYWORDS, TIPS

router = APIRouter()
RuleStatus = Literal["identified", "ingested", "reviewed", "converted", "templated", "tested", "approved", "awaiting_review"]


# ---------- public knowledge base ----------

class Rule(BaseModel):
    id: str
    element: str
    requirement: str
    measurement: str
    unit: str
    source: str
    kind: str
    status: str = "awaiting_review"
    note: str = ""


class KB(BaseModel):
    version: str
    publications: list
    rules: List[Rule]
    doc_types: list
    glossary: list
    tips: List[str]
    faqs: list


async def _rules() -> List[Rule]:
    states = {r["rule_id"]: r for r in await db.rule_reviews.find({}, {"_id": 0}).to_list(500)}
    return [Rule(**r, status=states.get(r["id"], {}).get("status", "awaiting_review"), note=states.get(r["id"], {}).get("note", "")) for r in RULES]


@router.get("/kb", response_model=KB)
async def knowledge_base():
    return KB(version=KB_VERSION, publications=PUBLICATIONS, rules=await _rules(), doc_types=DOC_TYPES,
              glossary=GLOSSARY, tips=TIPS, faqs=FAQS)


class SsicOut(BaseModel):
    code: str
    title: str
    series: str
    reason: str
    status: str = "Seed entry - verify against SECNAV M-5210.2"


@router.get("/ssic", response_model=List[SsicOut])
async def ssic_search(q: str = ""):
    words = [w for w in q.lower().split() if len(w) > 1]
    out = []
    for code, title, series in SSIC:
        hay = f"{code} {title} {SSIC_KEYWORDS.get(code, '')}".lower()
        hits = [w for w in words if w in hay]
        if not words or hits:
            reason = f"Matches: {', '.join(hits)}" if hits else "Browse"
            out.append((len(hits), SsicOut(code=code, title=title, series=series, reason=reason)))
    out.sort(key=lambda x: -x[0])
    return [o for _, o in out]


# ---------- account ----------

class Me(BaseModel):
    user_id: str
    email: str = ""
    role: str
    paid: bool


@router.get("/me", response_model=Me)
async def me(member: dict = Depends(current_member)):
    return Me(user_id=member["user_id"], email=member.get("email", ""), role=member["role"], paid=is_paid(member))


class Profile(BaseModel):
    greeting: str = ""
    service: Literal["USMC", "USN"] = "USMC"
    letterhead: List[str] = []
    sender: str = ""
    originator_code: str = ""
    signer_name: str = ""
    signer_title: str = ""
    tone: str = "Formal and professional"


@router.get("/me/profile", response_model=Profile)
async def get_profile(member: dict = Depends(current_member)):
    return Profile(**(member.get("profile") or {}))


@router.put("/me/profile", response_model=Profile)
async def put_profile(body: Profile, member: dict = Depends(current_member)):
    await db.users.update_one({"user_id": member["user_id"]}, {"$set": {"profile": body.model_dump()}})
    return body


class LetterheadIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    service: Literal["USMC", "USN"] = "USMC"
    lines: List[str] = Field(..., min_length=1, max_length=6)
    sender: str = Field("", max_length=160)
    originator_code: str = Field("", max_length=40)


class Letterhead(LetterheadIn):
    id: str


class LetterheadList(BaseModel):
    items: List[Letterhead]
    default_id: str = ""


async def _letterheads(user_id: str) -> LetterheadList:
    u = await db.users.find_one({"user_id": user_id}, {"_id": 0, "letterheads": 1, "letterhead_default": 1}) or {}
    return LetterheadList(items=[Letterhead(**x) for x in u.get("letterheads", [])], default_id=u.get("letterhead_default", ""))


def _clean(body: LetterheadIn) -> dict:
    lines = [x.strip() for x in body.lines if x.strip()]
    if not lines or any(len(x) > 80 for x in lines):
        raise HTTPException(status_code=422, detail="Add 1 to 6 letterhead lines of up to 80 characters (public information only)")
    from routers.ai import SENSITIVE
    for rx, label in SENSITIVE:
        if rx.search(" ".join([*lines, body.name, body.sender, body.originator_code])):
            raise HTTPException(status_code=422, detail=f"Letterhead appears to contain {label}. Letterheads are public information only.")
    return {**body.model_dump(), "lines": lines}


async def _apply_default(member: dict, lh: dict):
    """The default unit letterhead feeds the profile, which pre-fills every new letter."""
    prof = Profile(**(member.get("profile") or {})).model_dump()
    prof.update({"letterhead": lh["lines"], "service": lh["service"]})
    if lh.get("sender"):
        prof["sender"] = lh["sender"]
    if lh.get("originator_code"):
        prof["originator_code"] = lh["originator_code"]
    await db.users.update_one({"user_id": member["user_id"]}, {"$set": {"profile": prof, "letterhead_default": lh["id"]}})


@router.get("/me/letterheads", response_model=LetterheadList)
async def list_letterheads(member: dict = Depends(current_member)):
    return await _letterheads(member["user_id"])


@router.post("/me/letterheads", response_model=LetterheadList)
async def add_letterhead(body: LetterheadIn, member: dict = Depends(current_member)):
    current = await _letterheads(member["user_id"])
    if len(current.items) >= 20:
        raise HTTPException(status_code=422, detail="You can save up to 20 unit letterheads")
    lh = {**_clean(body), "id": str(uuid.uuid4())}
    await db.users.update_one({"user_id": member["user_id"]}, {"$push": {"letterheads": lh}})
    if not current.items:
        await _apply_default(member, lh)
    return await _letterheads(member["user_id"])


@router.put("/me/letterheads/{lh_id}", response_model=LetterheadList)
async def update_letterhead(lh_id: str, body: LetterheadIn, member: dict = Depends(current_member)):
    lh = {**_clean(body), "id": lh_id}
    res = await db.users.update_one({"user_id": member["user_id"], "letterheads.id": lh_id}, {"$set": {"letterheads.$": lh}})
    if not res.matched_count:
        raise HTTPException(status_code=404, detail="Letterhead not found")
    if (await _letterheads(member["user_id"])).default_id == lh_id:
        await _apply_default(member, lh)
    return await _letterheads(member["user_id"])


@router.put("/me/letterheads/{lh_id}/default", response_model=LetterheadList)
async def default_letterhead(lh_id: str, member: dict = Depends(current_member)):
    lh = next((x for x in (await _letterheads(member["user_id"])).items if x.id == lh_id), None)
    if not lh:
        raise HTTPException(status_code=404, detail="Letterhead not found")
    await _apply_default(member, lh.model_dump())
    return await _letterheads(member["user_id"])


@router.delete("/me/letterheads/{lh_id}", response_model=LetterheadList)
async def remove_letterhead(lh_id: str, member: dict = Depends(current_member)):
    """Member-triggered removal of one saved letterhead from their own settings (documents keep their lines)."""
    await db.users.update_one({"user_id": member["user_id"]}, {"$pull": {"letterheads": {"id": lh_id}}})
    cur = await _letterheads(member["user_id"])
    if cur.default_id == lh_id:
        await db.users.update_one({"user_id": member["user_id"]}, {"$set": {"letterhead_default": ""}})
    return await _letterheads(member["user_id"])


@router.get("/me/export")
async def export_my_data(member: dict = Depends(current_member)):
    uid = member["user_id"]
    docs = await db.documents.find({"user_id": uid}, {"_id": 0}).to_list(1000)
    user = await db.users.find_one({"user_id": uid}, {"_id": 0, "stripe_customer_id": 0})
    return {"exported_at": datetime.now(timezone.utc).isoformat(), "account": user, "documents": docs}


@router.delete("/me/data")
async def delete_my_data(member: dict = Depends(current_member)):
    uid = member["user_id"]
    for coll in ("documents", "document_versions", "chat_messages"):
        await db[coll].delete_many({"user_id": uid})
    await db.users.update_one({"user_id": uid}, {"$unset": {"profile": ""}})
    return {"deleted": True}


class CorrectionIn(BaseModel):
    topic: str
    detail: str
    source: str = ""


@router.post("/corrections")
async def submit_correction(body: CorrectionIn, member: dict = Depends(current_member)):
    await db.corrections.insert_one({**body.model_dump(), "user_id": member["user_id"], "status": "open",
                                     "created_at": datetime.now(timezone.utc)})
    return {"submitted": True}


# ---------- admin ----------

class AdminUser(BaseModel):
    user_id: str
    email: str = ""
    role: str
    sub_status: Optional[str] = None


class AdminUsers(BaseModel):
    roles: List[str]
    users: List[AdminUser]


@router.get("/users", response_model=AdminUsers)
async def list_users(admin: dict = Depends(require_role("admin"))):
    people = await db.users.find(IN_ENV, {"_id": 0}).to_list(1000)
    return AdminUsers(roles=[r for r in ROLES if RANK[r] <= RANK[admin["role"]]],
                      users=[AdminUser(user_id=p["user_id"], email=p.get("email", ""), role=effective_role(p.get("role")),
                                       sub_status=p.get("sub_status")) for p in people])


class RoleIn(BaseModel):
    role: str


@router.patch("/users/{user_id}/role")
async def set_role(user_id: str, body: RoleIn, admin: dict = Depends(require_role("admin"))):
    if body.role not in ROLES or RANK[body.role] > RANK[admin["role"]]:
        raise HTTPException(status_code=403, detail="Not allowed")
    target = await db.users.find_one({"user_id": user_id, **IN_ENV}, {"_id": 0})
    if target is None:
        raise HTTPException(status_code=404, detail="Not found")
    if (effective_role(target.get("role")) == "admin" and body.role != "admin"
            and await db.users.count_documents({"role": "admin", **IN_ENV}) <= 1):
        raise HTTPException(status_code=409, detail="Keep at least one admin")
    await db.users.update_one({"user_id": user_id}, {"$set": {"role": body.role}})
    await db.audit_log.insert_one({"actor": admin["user_id"], "action": f"set role {body.role}", "target": user_id,
                                   "at": datetime.now(timezone.utc)})
    return {"user_id": user_id, "role": body.role}


class RuleReviewIn(BaseModel):
    status: RuleStatus
    note: str = ""


@router.patch("/admin/rules/{rule_id}", response_model=Rule)
async def review_rule(rule_id: str, body: RuleReviewIn, admin: dict = Depends(require_role("admin"))):
    if rule_id not in {r["id"] for r in RULES}:
        raise HTTPException(status_code=404, detail="Rule not found")
    await db.rule_reviews.update_one({"rule_id": rule_id}, {"$set": {"rule_id": rule_id, "status": body.status, "note": body.note,
                                                                     "reviewer": admin["user_id"], "at": datetime.now(timezone.utc)}}, upsert=True)
    await db.audit_log.insert_one({"actor": admin["user_id"], "action": f"rule {rule_id} -> {body.status}", "target": rule_id,
                                   "at": datetime.now(timezone.utc)})
    return next(r for r in await _rules() if r.id == rule_id)


class AuditRow(BaseModel):
    actor: str
    action: str
    target: str
    at: datetime


@router.get("/admin/audit", response_model=List[AuditRow])
async def audit(admin: dict = Depends(require_role("admin"))):
    return [AuditRow(**r) for r in await db.audit_log.find({}, {"_id": 0}).sort("at", -1).to_list(100)]


class CorrectionRow(BaseModel):
    topic: str
    detail: str
    source: str = ""
    status: str
    created_at: datetime


@router.get("/admin/corrections", response_model=List[CorrectionRow])
async def corrections(admin: dict = Depends(require_role("admin"))):
    return [CorrectionRow(**r) for r in await db.corrections.find({}, {"_id": 0}).sort("created_at", -1).to_list(200)]
