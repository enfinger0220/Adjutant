"""Save exported staff papers into each member's own Google Drive (per-user OAuth, drive.file scope).

Tokens never leave the backend; they are stored encrypted per user. Uploads go to a
folder named "The Adjutant" that the app creates in the member's Drive."""

import base64
import hashlib
import json
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import urlencode

import httpx
from cryptography.fernet import Fernet
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel

from lib.account import require_paid
from lib.awards import require_award_fits
from lib.db import db
from lib.docgen import build_docx, build_pdf

router = APIRouter(prefix="/drive")
SCOPE = "https://www.googleapis.com/auth/drive.file"
FOLDER = "The Adjutant"
AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
STAFF_PAPERS = ("decision_paper", "info_paper", "point_paper", "award")
MIME = {"docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "pdf": "application/pdf"}


class DriveStatus(BaseModel):
    configured: bool
    connected: bool
    email: str = ""
    folder: str = FOLDER
    redirect_uri: str


class DriveConnect(BaseModel):
    authorization_url: str


class DriveUpload(BaseModel):
    file_id: str
    name: str
    web_link: str
    folder: str = FOLDER


def _client() -> tuple[str, str]:
    cid, secret = os.environ.get("GOOGLE_CLIENT_ID", ""), os.environ.get("GOOGLE_CLIENT_SECRET", "")
    return cid, secret


def _configured() -> bool:
    return all(_client())


def _require_configured():
    if not _configured():
        raise HTTPException(status_code=503, detail="Google Drive saving is not configured yet")


def _fernet() -> Fernet:
    key = hashlib.sha256(("adjutant-drive:" + _client()[1]).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def _redirect_uri(request: Request) -> str:
    host = request.headers.get("x-forwarded-host") or request.headers.get("host", "")
    proto = request.headers.get("x-forwarded-proto") or ("http" if host.startswith("localhost") else "https")
    return f"{proto.split(',')[0]}://{host.split(',')[0]}/api/drive/callback"


@router.get("/status", response_model=DriveStatus)
async def drive_status(request: Request, member: dict = Depends(require_paid)):
    cred = await db.drive_credentials.find_one({"user_id": member["user_id"]}, {"_id": 0, "email": 1})
    return DriveStatus(configured=_configured(), connected=bool(cred) and _configured(), email=(cred or {}).get("email", ""),
                       redirect_uri=_redirect_uri(request))


@router.get("/connect", response_model=DriveConnect)
async def drive_connect(request: Request, return_to: str = "/settings", member: dict = Depends(require_paid)):
    _require_configured()
    state = secrets.token_urlsafe(32)
    safe_return = return_to if re.fullmatch(r"/[A-Za-z0-9/_-]*", return_to) else "/settings"
    redirect_uri = _redirect_uri(request)
    await db.drive_oauth_states.insert_one({"state": state, "user_id": member["user_id"], "return_to": safe_return,
                                            "redirect_uri": redirect_uri, "created_at": datetime.now(timezone.utc)})
    params = {"client_id": _client()[0], "redirect_uri": redirect_uri, "response_type": "code", "scope": f"{SCOPE} email",
              "access_type": "offline", "prompt": "consent", "include_granted_scopes": "true", "state": state}
    return DriveConnect(authorization_url=f"{AUTH_URL}?{urlencode(params)}")


@router.get("/callback")
async def drive_callback(state: str = Query(""), code: str = Query(""), error: str = Query("")):
    st = await db.drive_oauth_states.find_one_and_delete({"state": state}) if state else None
    if not st or st["created_at"].replace(tzinfo=timezone.utc) < datetime.now(timezone.utc) - timedelta(minutes=15):
        return RedirectResponse("/settings?drive=expired")
    back = st["return_to"]
    sep = "&" if "?" in back else "?"
    if error or not code or not _configured():
        return RedirectResponse(f"{back}{sep}drive=cancelled")
    cid, secret = _client()
    async with httpx.AsyncClient(timeout=20) as http:
        r = await http.post(TOKEN_URL, data={"code": code, "client_id": cid, "client_secret": secret,
                                             "redirect_uri": st["redirect_uri"], "grant_type": "authorization_code"})
    if r.status_code != 200:
        return RedirectResponse(f"{back}{sep}drive=failed")
    tok = r.json()
    if SCOPE not in (tok.get("scope") or "").split():
        return RedirectResponse(f"{back}{sep}drive=scope")
    email = ""
    if tok.get("id_token"):
        try:
            payload = tok["id_token"].split(".")[1]
            email = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))).get("email", "")
        except (IndexError, ValueError):
            email = ""
    prev = await db.drive_credentials.find_one({"user_id": st["user_id"]}, {"_id": 0, "refresh_token": 1})
    refresh = _fernet().encrypt(tok["refresh_token"].encode()).decode() if tok.get("refresh_token") else (prev or {}).get("refresh_token")
    if not refresh:
        return RedirectResponse(f"{back}{sep}drive=failed")
    await db.drive_credentials.update_one({"user_id": st["user_id"]}, {"$set": {
        "user_id": st["user_id"], "refresh_token": refresh, "email": email, "folder_id": None,
        "access_token": _fernet().encrypt(tok["access_token"].encode()).decode(),
        "expires_at": datetime.now(timezone.utc) + timedelta(seconds=int(tok.get("expires_in", 3600)) - 60),
        "updated_at": datetime.now(timezone.utc)}}, upsert=True)
    return RedirectResponse(f"{back}{sep}drive=connected")


async def _access_token(user_id: str) -> tuple[str, dict]:
    cred = await db.drive_credentials.find_one({"user_id": user_id}, {"_id": 0})
    if not cred:
        raise HTTPException(status_code=409, detail="Connect your Google Drive first")
    f = _fernet()
    if cred.get("expires_at") and cred["expires_at"].replace(tzinfo=timezone.utc) > datetime.now(timezone.utc):
        return f.decrypt(cred["access_token"].encode()).decode(), cred
    cid, secret = _client()
    async with httpx.AsyncClient(timeout=20) as http:
        r = await http.post(TOKEN_URL, data={"client_id": cid, "client_secret": secret, "grant_type": "refresh_token",
                                             "refresh_token": f.decrypt(cred["refresh_token"].encode()).decode()})
    if r.status_code != 200:
        raise HTTPException(status_code=409, detail="Your Google Drive connection expired. Reconnect it and try again.")
    tok = r.json()
    await db.drive_credentials.update_one({"user_id": user_id}, {"$set": {
        "access_token": f.encrypt(tok["access_token"].encode()).decode(),
        "expires_at": datetime.now(timezone.utc) + timedelta(seconds=int(tok.get("expires_in", 3600)) - 60)}})
    return tok["access_token"], cred


async def _folder_id(http: httpx.AsyncClient, user_id: str, cred: dict) -> str:
    fid: Optional[str] = cred.get("folder_id")
    if fid:
        r = await http.get(f"https://www.googleapis.com/drive/v3/files/{fid}", params={"fields": "id,trashed"})
        if r.status_code == 200 and not r.json().get("trashed"):
            return fid
    q = f"name = '{FOLDER}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false"
    r = await http.get("https://www.googleapis.com/drive/v3/files", params={"q": q, "fields": "files(id)", "spaces": "drive"})
    files = r.json().get("files", []) if r.status_code == 200 else []
    if files:
        fid = files[0]["id"]
    else:
        r = await http.post("https://www.googleapis.com/drive/v3/files", json={"name": FOLDER, "mimeType": "application/vnd.google-apps.folder"})
        if r.status_code not in (200, 201):
            raise HTTPException(status_code=502, detail="Google Drive refused to create the folder")
        fid = r.json()["id"]
    await db.drive_credentials.update_one({"user_id": user_id}, {"$set": {"folder_id": fid}})
    return fid


@router.post("/upload/{doc_id}/{fmt}", response_model=DriveUpload)
async def drive_upload(doc_id: str, fmt: str, member: dict = Depends(require_paid)):
    _require_configured()
    if fmt not in MIME:
        raise HTTPException(status_code=400, detail="Unsupported format")
    doc = await db.documents.find_one({"id": doc_id, "user_id": member["user_id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    if doc.get("doc_type") not in STAFF_PAPERS:
        raise HTTPException(status_code=400, detail="Drive saving is available for staff papers and awards")
    require_award_fits(doc)
    token, cred = await _access_token(member["user_id"])
    data = build_docx(doc) if fmt == "docx" else build_pdf(doc)
    name = f"{re.sub(r'[^A-Za-z0-9 _-]+', '_', doc.get('title') or 'Staff paper')[:80]}.{fmt}"
    async with httpx.AsyncClient(timeout=60, headers={"Authorization": f"Bearer {token}"}) as http:
        folder = await _folder_id(http, member["user_id"], cred)
        boundary = "adjutant" + secrets.token_hex(8)
        meta = json.dumps({"name": name, "parents": [folder]}).encode()
        body = (f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n".encode() + meta +
                f"\r\n--{boundary}\r\nContent-Type: {MIME[fmt]}\r\n\r\n".encode() + data + f"\r\n--{boundary}--".encode())
        r = await http.post("https://www.googleapis.com/upload/drive/v3/files",
                            params={"uploadType": "multipart", "fields": "id,name,webViewLink"},
                            content=body, headers={"Content-Type": f"multipart/related; boundary={boundary}"})
    if r.status_code not in (200, 201):
        raise HTTPException(status_code=502, detail="Google Drive upload failed. Try again shortly.")
    f = r.json()
    return DriveUpload(file_id=f["id"], name=f.get("name", name), web_link=f.get("webViewLink", ""))


@router.delete("/connection")
async def drive_disconnect(member: dict = Depends(require_paid)):
    """Member-triggered disconnect: revoke at Google, then forget this member's tokens only."""
    cred = await db.drive_credentials.find_one({"user_id": member["user_id"]}, {"_id": 0})
    if cred and _configured():
        try:
            tok = _fernet().decrypt(cred["refresh_token"].encode()).decode()
            async with httpx.AsyncClient(timeout=10) as http:
                await http.post("https://oauth2.googleapis.com/revoke", data={"token": tok})
        except Exception:  # noqa: BLE001 - revocation is best effort
            pass
    await db.drive_credentials.delete_one({"user_id": member["user_id"]})
    return {"connected": False}
