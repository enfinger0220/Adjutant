"""Structured correspondence model - every element keeps its semantic role (no HTML blobs)."""

import uuid
from datetime import datetime, timezone
from typing import List, Literal, Optional

from pydantic import BaseModel, Field

DocType = Literal["naval_letter", "loa", "appointment", "memo_mfr", "memo_from_to", "endorsement", "decision_paper", "info_paper", "point_paper", "award"]
AwardKind = Literal["coc", "mast", "nam", "ncm", "msm"]
ReviewStatus = Literal["draft", "missing_info", "corrections_required", "checks_passed", "ready_for_review", "user_reviewed"]


class Paragraph(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    level: int = Field(0, ge=0, le=3)
    text: str = ""


class Signature(BaseModel):
    name: str = ""
    title: str = ""
    by_direction: bool = False
    by_direction_confirmed: bool = False
    acting: bool = False


class Alternative(BaseModel):
    title: str = ""
    description: str = ""
    advantages: str = ""
    disadvantages: str = ""
    cost: str = ""


class DecisionPaper(BaseModel):
    decision_required: str = ""
    purpose: str = ""
    background: str = ""
    facts: List[str] = Field(default_factory=list)
    assumptions: List[str] = Field(default_factory=list)
    alternatives: List[Alternative] = Field(default_factory=list)
    personnel: str = ""
    risks: str = ""
    coordination: str = ""
    recommendation: str = ""
    decision_date: str = ""
    options: List[str] = Field(default_factory=lambda: ["Approve", "Disapprove", "Approve with modifications", "Return for further coordination"])


class InfoPaper(BaseModel):
    purpose: str = ""
    key_points: List[str] = Field(default_factory=list)
    discussion: str = ""
    way_ahead: str = ""


class TalkingPoint(BaseModel):
    text: str = ""
    subs: List[str] = Field(default_factory=list)


class PointPaper(BaseModel):
    bottom_line: str = ""
    points: List[TalkingPoint] = Field(default_factory=list)


class AwardInfo(BaseModel):
    kind: AwardKind = "nam"
    rank: str = ""
    name: str = ""
    pronoun: Literal["he", "she"] = "he"
    unit: str = ""
    billet: str = ""
    period_from: str = ""
    period_to: str = ""
    occasion: str = ""
    accomplishments: List[str] = Field(default_factory=list)
    impact: str = ""
    citation: str = ""


class DocumentIn(BaseModel):
    doc_type: DocType = "naval_letter"
    title: str = "Untitled correspondence"
    service: Literal["USMC", "USN"] = "USMC"
    letterhead: List[str] = Field(default_factory=list)
    ssic: str = ""
    originator_code: str = ""
    serial: str = ""
    date: str = ""
    sender: str = ""
    recipient: str = ""
    via: List[str] = Field(default_factory=list)
    subject: str = ""
    references: List[str] = Field(default_factory=list)
    enclosures: List[str] = Field(default_factory=list)
    paragraphs: List[Paragraph] = Field(default_factory=list)
    signature: Signature = Field(default_factory=Signature)
    copy_to: List[str] = Field(default_factory=list)
    endorsement_number: int = Field(1, ge=1, le=10)
    basic_letter: str = ""
    review_status: ReviewStatus = "draft"
    tags: List[str] = Field(default_factory=list)
    favorite: bool = False
    archived: bool = False
    decision: Optional[DecisionPaper] = None
    info: Optional[InfoPaper] = None
    point: Optional[PointPaper] = None
    award: Optional[AwardInfo] = None


class Document(DocumentIn):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    version: int = 1
    kb_version: str = ""
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class DocumentVersion(BaseModel):
    version: int
    saved_at: datetime
    title: str
    subject: str


class AwardLimit(BaseModel):
    kind: AwardKind
    label: str
    heading: str
    chars: Optional[int] = None
    lines: Optional[int] = None
    caps: bool
    landscape: bool
    soa: bool
    soa_pages: Optional[int] = None
    rule: str
    source: str


class AwardCheck(BaseModel):
    chars: int
    lines: int
    soa_pages: int
    ok: bool
    problems: List[str]


class PageCount(BaseModel):
    pages: int


class ParsedText(BaseModel):
    filename: str
    text: str
