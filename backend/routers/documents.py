import io
import re
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response

from lib.account import current_member, require_paid
from lib.db import db
from lib.docgen import build_docx, build_pdf, build_txt, pdf_page_count
from lib.awards import require_award_fits
from lib.knowledge import KB_VERSION
from models.document import Document, DocumentIn, DocumentVersion, PageCount, ParsedText

router = APIRouter()
MAX_UPLOAD = 5 * 1024 * 1024


async def _get_owned(doc_id: str, member: dict) -> dict:
    doc = await db.documents.find_one({"id": doc_id, "user_id": member["user_id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return doc


@router.get("/documents", response_model=List[Document])
async def list_documents(member: dict = Depends(require_paid)):
    docs = await db.documents.find({"user_id": member["user_id"]}, {"_id": 0}).sort("updated_at", -1).to_list(500)
    return [Document(**d) for d in docs]


@router.post("/documents", response_model=Document)
async def create_document(body: DocumentIn, member: dict = Depends(require_paid)):
    doc = Document(**body.model_dump(), user_id=member["user_id"], kb_version=KB_VERSION)
    await db.documents.insert_one(doc.model_dump())
    return doc


@router.post("/documents/page-count", response_model=PageCount)
async def page_count(body: DocumentIn):
    """Render the draft exactly as the PDF export would and report its page count."""
    return PageCount(pages=pdf_page_count(body.model_dump()))


@router.get("/documents/{doc_id}", response_model=Document)
async def get_document(doc_id: str, member: dict = Depends(require_paid)):
    return Document(**await _get_owned(doc_id, member))


@router.put("/documents/{doc_id}", response_model=Document)
async def update_document(doc_id: str, body: DocumentIn, member: dict = Depends(require_paid)):
    prev = await _get_owned(doc_id, member)
    # preserve the previous version - originals are never overwritten without a copy
    await db.document_versions.insert_one({**prev, "doc_id": doc_id, "saved_at": datetime.now(timezone.utc)})
    updated = Document(**{**body.model_dump(), "id": doc_id, "user_id": member["user_id"], "version": prev.get("version", 1) + 1,
                          "kb_version": KB_VERSION, "created_at": prev["created_at"], "updated_at": datetime.now(timezone.utc)})
    await db.documents.replace_one({"id": doc_id, "user_id": member["user_id"]}, updated.model_dump())
    return updated


@router.delete("/documents/{doc_id}")
async def delete_document(doc_id: str, member: dict = Depends(require_paid)):
    res = await db.documents.delete_one({"id": doc_id, "user_id": member["user_id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Document not found")
    await db.document_versions.delete_many({"doc_id": doc_id, "user_id": member["user_id"]})
    return {"deleted": True}


@router.post("/documents/{doc_id}/duplicate", response_model=Document)
async def duplicate_document(doc_id: str, member: dict = Depends(require_paid)):
    src = await _get_owned(doc_id, member)
    body = DocumentIn(**{**src, "title": f"Copy of {src['title']}", "review_status": "draft"})
    return await create_document(body, member)


@router.get("/documents/{doc_id}/versions", response_model=List[DocumentVersion])
async def list_versions(doc_id: str, member: dict = Depends(require_paid)):
    await _get_owned(doc_id, member)
    rows = await db.document_versions.find({"doc_id": doc_id, "user_id": member["user_id"]}, {"_id": 0}).sort("version", -1).to_list(100)
    return [DocumentVersion(version=r["version"], saved_at=r["saved_at"], title=r["title"], subject=r.get("subject", "")) for r in rows]


@router.post("/documents/{doc_id}/versions/{version}/restore", response_model=Document)
async def restore_version(doc_id: str, version: int, member: dict = Depends(require_paid)):
    await _get_owned(doc_id, member)
    old = await db.document_versions.find_one({"doc_id": doc_id, "user_id": member["user_id"], "version": version}, {"_id": 0})
    if not old:
        raise HTTPException(status_code=404, detail="Version not found")
    return await update_document(doc_id, DocumentIn(**old), member)


@router.get("/documents/{doc_id}/export/{fmt}")
async def export_document(doc_id: str, fmt: str, member: dict = Depends(require_paid)):
    doc = await _get_owned(doc_id, member)
    require_award_fits(doc)
    safe = re.sub(r"[^A-Za-z0-9_-]+", "_", doc["title"])[:60] or "document"
    if fmt == "docx":
        return Response(build_docx(doc), media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        headers={"Content-Disposition": f'attachment; filename="{safe}.docx"'})
    if fmt == "pdf":
        return Response(build_pdf(doc), media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{safe}.pdf"'})
    if fmt == "txt":
        return Response(build_txt(doc), media_type="text/plain", headers={"Content-Disposition": f'attachment; filename="{safe}.txt"'})
    raise HTTPException(status_code=400, detail="Unsupported format")


@router.post("/documents/parse", response_model=ParsedText)
async def parse_upload(file: UploadFile = File(...), member: dict = Depends(require_paid)):
    name = (file.filename or "").lower()
    data = await file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(status_code=413, detail="File exceeds 5 MB")
    if name.endswith(".txt"):
        text = data.decode("utf-8", errors="replace")
    elif name.endswith(".docx"):
        if not data.startswith(b"PK"):
            raise HTTPException(status_code=400, detail="Not a valid DOCX file")
        from docx import Document as Docx
        text = "\n".join(p.text for p in Docx(io.BytesIO(data)).paragraphs)
    elif name.endswith(".pdf"):
        if not data.startswith(b"%PDF"):
            raise HTTPException(status_code=400, detail="Not a valid PDF file")
        raise HTTPException(status_code=415, detail="PDF text extraction is not available yet - paste the text instead")
    else:
        raise HTTPException(status_code=415, detail="Supported: .docx, .txt (or paste text)")
    return ParsedText(filename=file.filename or "upload", text=text)
