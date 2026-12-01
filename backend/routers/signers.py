"""Personal signer profiles: a member saves signers once and picks them in any letter."""

import uuid
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from lib.account import current_member
from lib.db import db
from routers.ai import SENSITIVE

router = APIRouter(prefix="/me/signers")


class SignerIn(BaseModel):
    label: str = Field(..., min_length=1, max_length=60)
    name: str = Field(..., min_length=1, max_length=80)
    title: str = Field("", max_length=120)
    by_direction: bool = False
    acting: bool = False


class Signer(SignerIn):
    id: str


async def _list(user_id: str) -> List[Signer]:
    u = await db.users.find_one({"user_id": user_id}, {"_id": 0, "signers": 1}) or {}
    return [Signer(**x) for x in u.get("signers", [])]


def _check(body: SignerIn):
    for rx, label in SENSITIVE:
        if rx.search(" ".join([body.label, body.name, body.title])):
            raise HTTPException(status_code=422, detail=f"Signer appears to contain {label}")


@router.get("", response_model=List[Signer])
async def list_signers(member: dict = Depends(current_member)):
    return await _list(member["user_id"])


@router.post("", response_model=List[Signer])
async def add_signer(body: SignerIn, member: dict = Depends(current_member)):
    _check(body)
    if len(await _list(member["user_id"])) >= 30:
        raise HTTPException(status_code=422, detail="You can save up to 30 signers")
    await db.users.update_one({"user_id": member["user_id"]}, {"$push": {"signers": {**body.model_dump(), "id": str(uuid.uuid4())}}})
    return await _list(member["user_id"])


@router.put("/{signer_id}", response_model=List[Signer])
async def update_signer(signer_id: str, body: SignerIn, member: dict = Depends(current_member)):
    _check(body)
    res = await db.users.update_one({"user_id": member["user_id"], "signers.id": signer_id}, {"$set": {"signers.$": {**body.model_dump(), "id": signer_id}}})
    if not res.matched_count:
        raise HTTPException(status_code=404, detail="Signer not found")
    return await _list(member["user_id"])


@router.delete("/{signer_id}", response_model=List[Signer])
async def remove_signer(signer_id: str, member: dict = Depends(current_member)):
    """Member-triggered removal from their own saved signers; letters already written keep their signature block."""
    await db.users.update_one({"user_id": member["user_id"]}, {"$pull": {"signers": {"id": signer_id}}})
    return await _list(member["user_id"])
