from typing import List

from fastapi import APIRouter, HTTPException

from lib.awards import LIMITS, check_award
from models.document import AwardCheck, AwardLimit, DocumentIn

router = APIRouter(prefix="/awards")


@router.get("/limits", response_model=List[AwardLimit])
async def award_limits():
    return [AwardLimit(kind=k, **{f: v.get(f) for f in AwardLimit.model_fields if f != "kind"}) for k, v in LIMITS.items()]


@router.post("/check", response_model=AwardCheck)
async def award_check(body: DocumentIn):
    d = body.model_dump()
    if not d.get("award"):
        raise HTTPException(status_code=422, detail="award details are required")
    return AwardCheck(**check_award(d))
