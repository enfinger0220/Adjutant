import os, json, urllib.request, urllib.parse, asyncio, sys
sys.path.insert(0, "/app/backend")
from dotenv import load_dotenv; load_dotenv("/app/backend/.env")
from lib.db import db
SK = os.environ["CLERK_SECRET_KEY"]


def bapi(path, body=None, method="POST"):
    req = urllib.request.Request("https://api.clerk.com/v1" + path, data=json.dumps(body).encode() if body is not None else None, method=method,
        headers={"Authorization": "Bearer " + SK, "Content-Type": "application/json", "User-Agent": "emergent-test"})
    return json.load(urllib.request.urlopen(req))


def get_or_create(email):
    found = bapi(f"/users?email_address={urllib.parse.quote(email)}", method="GET")
    if found:
        return found[0]
    return bapi("/users", {"email_address": [email], "password": "Test-pass-12345!", "skip_password_checks": True})


async def main():
    out = {}
    for key, email in (
        ("a", "tscheck-unit-a+clerk_test@example.com"),
        ("b", "tscheck-unit-b+clerk_test@example.com"),
        ("c", "tscheck-unit-c+clerk_test@example.com"),
    ):
        u = get_or_create(email)
        await db.users.update_one({"user_id": u["id"]}, {"$set": {"user_id": u["id"], "role": "member", "email": email, "env": "preview"}}, upsert=True)
        s = bapi("/sessions", {"user_id": u["id"]})
        tok = bapi(f"/sessions/{s['id']}/tokens", {"expires_in_seconds": 3600})["jwt"]
        ticket = bapi("/sign_in_tokens", {"user_id": u["id"], "expires_in_seconds": 3600})["token"]
        out[key] = {"id": u["id"], "email": email, "token": tok, "ticket": ticket}
    json.dump(out, open("/tmp/unit_tokens.json", "w"))
    print({k: v["id"] for k, v in out.items()})

asyncio.run(main())
