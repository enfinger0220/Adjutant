from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from lib.account import require_paid
from lib.docgen import build_docx
from lib.redpen import add_comments, apply_fixes, inspect_doc, open_docx, text_to_docx, to_bytes
from models.document import DocumentIn

router = APIRouter(prefix="/redpen")
MAX_BYTES = 5 * 1024 * 1024
LETTER_TYPES = ("naval_letter", "memo_mfr", "memo_from_to", "endorsement", "loa", "appointment")
DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


class RedPenFinding(BaseModel):
    id: str
    rule: str
    severity: Literal["error", "warning", "info"]
    title: str
    detail: str
    cite: str
    paragraph: Optional[int] = None
    fixable: bool = False
    fix: Optional[str] = None


class RedPenParagraph(BaseModel):
    i: int
    text: str
    role: str
    start: float = 0.0
    align: str = "left"


class RedPenSummary(BaseModel):
    errors: int
    warnings: int
    info: int
    checks_run: int
    score: int


class ManualInfo(BaseModel):
    title: str
    edition: str
    url: str


class RedPenReport(BaseModel):
    findings: List[RedPenFinding]
    paragraphs: List[RedPenParagraph]
    summary: RedPenSummary
    manual: ManualInfo
    marine_supplement_loaded: bool
    layout_checked: bool = True


class RedPenText(BaseModel):
    text: str = Field(..., min_length=1, max_length=60000)


async def _read(file: UploadFile) -> bytes:
    if not (file.filename or "").lower().endswith(".docx"):
        raise HTTPException(status_code=415, detail="Upload a Word .docx file. For an older .doc, open it in Word and Save As .docx first.")
    data = await file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="File is larger than 5 MB")
    return data


def _open(data: bytes):
    try:
        return open_docx(data)
    except Exception:  # noqa: BLE001 - any parse failure is a bad upload
        raise HTTPException(status_code=422, detail="This file could not be read as a Word .docx document")


@router.post("/docx", response_model=RedPenReport)
async def inspect_upload(file: UploadFile = File(...)):
    """Inspect an uploaded Word file. The file is read in memory and never stored."""
    return RedPenReport(**inspect_doc(_open(await _read(file))))


@router.post("/text", response_model=RedPenReport)
async def inspect_text(body: RedPenText):
    """Pasted text has no page layout, so margins, fonts and positions are not checked."""
    return RedPenReport(**inspect_doc(_open(text_to_docx(body.text)), layout=False), layout_checked=False)


@router.post("/document", response_model=RedPenReport)
async def inspect_built(body: DocumentIn):
    """Inspect a document built in the app exactly as its Word export will be."""
    if body.doc_type not in LETTER_TYPES:
        raise HTTPException(status_code=422, detail="The Red Pen checks correspondence-manual formats (letters, memorandums, endorsements). Staff papers and awards have their own checks.")
    return RedPenReport(**inspect_doc(_open(build_docx(body.model_dump()))))


@router.post("/docx/markup")
async def markup_upload(file: UploadFile = File(...), mode: Literal["comments", "fix"] = Query("comments"), member: dict = Depends(require_paid)):
    """Return the member's own file with Red Pen comments, optionally with safe corrections applied.
    Everything the Red Pen does not touch (styles, headers, images, tables) is preserved."""
    data = await _read(file)
    doc = _open(data)
    report = inspect_doc(doc)
    anchors = list(doc.paragraphs)
    fixed = apply_fixes(doc, report) if mode == "fix" else []
    add_comments(doc, report, fixed, anchors)
    name = (file.filename or "document.docx").rsplit(".", 1)[0]
    suffix = "corrected" if mode == "fix" else "red-pen"
    return Response(to_bytes(doc), media_type=DOCX_MIME, headers={"Content-Disposition": f'attachment; filename="{name}_{suffix}.docx"'})
