"""Units: any signed-in user can create a unit (and becomes its unit admin). The unit admin adds members by email.
Any member can publish letterheads to the unit; every member sees them. Visibility is a single query predicate."""

import re
import uuid
from datetime import datetime, timezone
from typing import List, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from lib.account import current_member
from lib.db import db
from routers.ai import SENSITIVE

router = APIRouter(prefix="/units")
EMAIL_RX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class UnitIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)


class UnitLetterheadIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    service: Literal["USMC", "USN"] = "USMC"
    lines: List[str] = Field(..., min_length=1, max_length=6)
    sender: str = Field("", max_length=160)
    originator_code: str = Field("", max_length=40)


class UnitLetterhead(UnitLetterheadIn):
    id: str
    published_by: str = ""


class UnitMemberIn(BaseModel):
    email: str = Field(..., max_length=254)


class Unit(BaseModel):
    id: str
    name: str
    is_admin: bool
    admin_email: str
    member_emails: List[str]
    letterheads: List[UnitLetterhead]
    default_letterhead_id: str = ""


def _email(member: dict) -> str:
    return (member.get("email") or "").strip().lower()


def _visible(member: dict) -> dict:
    """Units the caller may see: ones they administer or whose member list contains their sign-in email."""
    ors = [{"admin_user_id": member["user_id"]}]
    if _email(member):
        ors.append({"member_emails": _email(member)})
    return {"$or": ors, "archived": {"$ne": True}}


def _out(u: dict, member: dict) -> Unit:
    return Unit(id=u["id"], name=u["name"], is_admin=u["admin_user_id"] == member["user_id"], admin_email=u.get("admin_email", ""),
                member_emails=u.get("member_emails", []), letterheads=[UnitLetterhead(**x) for x in u.get("letterheads", [])],
                default_letterhead_id=u.get("default_letterhead_id", ""))


async def _get(unit_id: str, member: dict) -> dict:
    u = await db.units.find_one({"id": unit_id, **_visible(member)}, {"_id": 0})
    if not u:
        raise HTTPException(status_code=404, detail="Unit not found")
    return u


def _require_admin(u: dict, member: dict):
    if u["admin_user_id"] != member["user_id"]:
        raise HTTPException(status_code=403, detail="Only the unit admin can do this")


def _screen(*texts: str):
    for rx, label in SENSITIVE:
        if rx.search(" ".join(texts)):
            raise HTTPException(status_code=422, detail=f"This appears to contain {label}. Unit letterheads are public information only.")


async def _list(member: dict) -> List[Unit]:
    rows = await db.units.find(_visible(member), {"_id": 0}).sort("name", 1).to_list(50)
    return [_out(u, member) for u in rows]


@router.get("", response_model=List[Unit])
async def list_units(member: dict = Depends(current_member)):
    return await _list(member)


@router.post("", response_model=List[Unit])
async def create_unit(body: UnitIn, member: dict = Depends(current_member)):
    _screen(body.name)
    if await db.units.count_documents({"admin_user_id": member["user_id"], "archived": {"$ne": True}}) >= 10:
        raise HTTPException(status_code=422, detail="You can administer up to 10 units")
    await db.units.insert_one({"id": str(uuid.uuid4()), "name": body.name.strip(), "admin_user_id": member["user_id"], "admin_email": _email(member),
                               "member_emails": [], "letterheads": [], "default_letterhead_id": "", "created_at": datetime.now(timezone.utc)})
    return await _list(member)


@router.post("/{unit_id}/members", response_model=List[Unit])
async def add_member(unit_id: str, body: UnitMemberIn, member: dict = Depends(current_member)):
    u = await _get(unit_id, member)
    _require_admin(u, member)
    email = body.email.strip().lower()
    if not EMAIL_RX.match(email):
        raise HTTPException(status_code=422, detail="Enter a valid email address")
    if len(u.get("member_emails", [])) >= 500:
        raise HTTPException(status_code=422, detail="A unit can have up to 500 members")
    await db.units.update_one({"id": unit_id}, {"$addToSet": {"member_emails": email}})
    return await _list(member)


@router.delete("/{unit_id}/members/{email}", response_model=List[Unit])
async def remove_member(unit_id: str, email: str, member: dict = Depends(current_member)):
    u = await _get(unit_id, member)
    target = _email(member) if email == "me" else email.strip().lower()
    if target != _email(member):  # anyone may leave ("me"); only the admin removes others
        _require_admin(u, member)
    await db.units.update_one({"id": unit_id}, {"$pull": {"member_emails": target}})
    return await _list(member)


@router.delete("/{unit_id}", response_model=List[Unit])
async def archive_unit(unit_id: str, member: dict = Depends(current_member)):
    u = await _get(unit_id, member)
    _require_admin(u, member)
    await db.units.update_one({"id": unit_id}, {"$set": {"archived": True}})  # soft delete
    return await _list(member)


@router.post("/{unit_id}/letterheads", response_model=List[Unit])
async def publish_letterhead(unit_id: str, body: UnitLetterheadIn, member: dict = Depends(current_member)):
    u = await _get(unit_id, member)
    lines = [x.strip() for x in body.lines if x.strip()]
    if not lines or any(len(x) > 80 for x in lines):
        raise HTTPException(status_code=422, detail="Add 1 to 6 letterhead lines of up to 80 characters")
    _screen(*lines, body.name, body.sender, body.originator_code)
    if len(u.get("letterheads", [])) >= 20:
        raise HTTPException(status_code=422, detail="A unit can publish up to 20 letterheads")
    lh = {**body.model_dump(), "lines": lines, "id": str(uuid.uuid4()), "published_by": _email(member)}
    update = {"$push": {"letterheads": lh}}
    if not u.get("default_letterhead_id"):
        update["$set"] = {"default_letterhead_id": lh["id"]}
    await db.units.update_one({"id": unit_id}, update)
    return await _list(member)


@router.put("/{unit_id}/letterheads/{lh_id}/default", response_model=List[Unit])
async def unit_default(unit_id: str, lh_id: str, member: dict = Depends(current_member)):
    u = await _get(unit_id, member)
    _require_admin(u, member)
    if not any(x["id"] == lh_id for x in u.get("letterheads", [])):
        raise HTTPException(status_code=404, detail="Letterhead not found")
    await db.units.update_one({"id": unit_id}, {"$set": {"default_letterhead_id": lh_id}})
    return await _list(member)


@router.delete("/{unit_id}/letterheads/{lh_id}", response_model=List[Unit])
async def unpublish_letterhead(unit_id: str, lh_id: str, member: dict = Depends(current_member)):
    u = await _get(unit_id, member)
    lh = next((x for x in u.get("letterheads", []) if x["id"] == lh_id), None)
    if not lh:
        raise HTTPException(status_code=404, detail="Letterhead not found")
    if u["admin_user_id"] != member["user_id"] and lh.get("published_by") != _email(member):
        raise HTTPException(status_code=403, detail="Only the unit admin or the member who published it can remove it")
    update = {"$pull": {"letterheads": {"id": lh_id}}}
    if u.get("default_letterhead_id") == lh_id:
        update["$set"] = {"default_letterhead_id": ""}
    await db.units.update_one({"id": unit_id}, update)
    return await _list(member)
