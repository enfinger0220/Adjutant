"""Shared Mongo handle — import `client`/`db` from here (server.py, routers, seed.py)."""

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel

load_dotenv(Path(__file__).parent.parent / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

logger = logging.getLogger(__name__)

# One entry per collection: every field a route filters, sorts, or dedupes on. Applied by ensure_indexes() at startup.
INDEXES: dict[str, list[IndexModel]] = {
    "users": [IndexModel([("user_id", ASCENDING)], name="user_id", unique=True)],
    "documents": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                  IndexModel([("user_id", ASCENDING), ("updated_at", DESCENDING)], name="user_updated")],
    "document_versions": [IndexModel([("doc_id", ASCENDING), ("user_id", ASCENDING), ("version", DESCENDING)], name="doc_version")],
    "chat_messages": [IndexModel([("session_id", ASCENDING), ("user_id", ASCENDING), ("created_at", ASCENDING)], name="session")],
    "payment_transactions": [IndexModel([("session_id", ASCENDING)], name="session_id", unique=True)],
    "rule_reviews": [IndexModel([("rule_id", ASCENDING)], name="rule_id", unique=True)],
    "audit_log": [IndexModel([("at", DESCENDING)], name="at")],
    "drive_credentials": [IndexModel([("user_id", ASCENDING)], name="user_id", unique=True)],
    "drive_oauth_states": [IndexModel([("state", ASCENDING)], name="state", unique=True),
                           IndexModel([("created_at", ASCENDING)], name="ttl", expireAfterSeconds=3600)],
    "tracked_marines": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                        IndexModel([("user_id", ASCENDING), ("archived", ASCENDING)], name="user_archived")],
    "tracker_settings": [IndexModel([("user_id", ASCENDING)], name="user_id", unique=True)],
    "cron_runs": [IndexModel([("run_id", ASCENDING)], name="run_id", unique=True)],
    "units": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("admin_user_id", ASCENDING)], name="admin"),
              IndexModel([("member_emails", ASCENDING)], name="member_emails")],
    "corrections": [IndexModel([("created_at", DESCENDING)], name="created_at")],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:  # one at a time so a bad spec skips only itself
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index; the log line names what to fix
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)
