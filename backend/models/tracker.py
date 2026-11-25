import uuid
from datetime import datetime, timezone
from typing import List, Literal

from pydantic import BaseModel, Field

TrackedAward = Literal["loa", "coc", "mast", "nam", "ncm", "msm"]
TrackStatus = Literal["pending", "submitted"]
Bucket = Literal["overdue", "due_soon", "upcoming", "submitted"]


class TrackedMarineIn(BaseModel):
    rank: str = Field("", max_length=20)
    name: str = Field(..., min_length=1, max_length=80)
    unit: str = Field("", max_length=120)
    award: TrackedAward = "nam"
    end_of_tour: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    notes: str = Field("", max_length=300)
    status: TrackStatus = "pending"


class TrackedMarine(TrackedMarineIn):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    doc_id: str = ""
    archived: bool = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class DueItem(TrackedMarineIn):
    id: str
    doc_id: str = ""
    due_date: str
    days_left: int
    bucket: Bucket


class TrackerBulkIn(BaseModel):
    rows: List[TrackedMarineIn] = Field(..., min_length=1, max_length=300)


class TrackerSettings(BaseModel):
    lead_days: dict[TrackedAward, int] = Field(default_factory=lambda: {"loa": 14, "coc": 30, "mast": 30, "nam": 60, "ncm": 60, "msm": 90})
    weekly_email: bool = True


class TrackerList(BaseModel):
    today: str
    items: List[DueItem]
    settings: TrackerSettings
