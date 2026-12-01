"""Membership billing: one $10 payment for lifetime access to everything. No subscription, no renewals.
Uses the official Stripe SDK with the owner's key (STRIPE_API_KEY). The amount is defined here only, never by the client."""

import logging
import os
from datetime import datetime, timezone
from typing import Optional

import stripe
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from lib.account import current_member, is_paid
from lib.db import db

router = APIRouter()
LIFETIME_CENTS = 1000
TAX_CODE = "txcd_10103001"  # Software as a service (required when Stripe Managed Payments is on)


def _stripe():
    key = os.environ.get("STRIPE_API_KEY", "")
    if not key:
        raise HTTPException(status_code=503, detail="Payments are not configured yet")
    if not key.startswith(("sk_", "rk_")):  # a publishable key (pk_) cannot create charges server-side
        raise HTTPException(status_code=503, detail="Payments are temporarily unavailable. The site owner needs to update the payment settings.")
    stripe.api_key = key
    return stripe


class CheckoutIn(BaseModel):
    origin_url: str


class CheckoutOut(BaseModel):
    checkout_url: str
    session_id: str


class Membership(BaseModel):
    status: str
    active: bool
    trial_end: Optional[datetime] = None
    current_period_end: Optional[datetime] = None
    cancel_at_period_end: bool = False


def _ts(v):
    return datetime.fromtimestamp(v, tz=timezone.utc) if v else None


async def _sync_subscription(user_id: str, sub) -> None:
    item = (sub.get("items") or {}).get("data", [{}])[0] if sub.get("items") else {}
    period_end = sub.get("current_period_end") or item.get("current_period_end")
    await db.users.update_one({"user_id": user_id}, {"$set": {
        "subscription_id": sub["id"], "sub_status": sub["status"], "trial_end": _ts(sub.get("trial_end")),
        "current_period_end": _ts(period_end), "cancel_at_period_end": bool(sub.get("cancel_at_period_end")),
        "sub_checked_at": datetime.now(timezone.utc)}})


async def _grant_lifetime(session_id: str, user_id: str) -> None:
    """Idempotent: the transaction flips to paid once, and access is granted once, however many times this runs."""
    res = await db.payment_transactions.update_one({"session_id": session_id, "user_id": user_id, "payment_status": {"$ne": "paid"}},
                                                   {"$set": {"status": "completed", "payment_status": "paid", "paid_at": datetime.now(timezone.utc)}})
    if res.modified_count:
        await db.users.update_one({"user_id": user_id}, {"$set": {"sub_status": "lifetime", "lifetime_paid_at": datetime.now(timezone.utc)}})


@router.post("/billing/checkout", response_model=CheckoutOut)
async def create_checkout(body: CheckoutIn, member: dict = Depends(current_member)):
    try:
        return await _create_checkout(body, member)
    except stripe.error.StripeError as e:
        logging.getLogger(__name__).error("Stripe checkout failed: %s", type(e).__name__)
        raise HTTPException(status_code=502, detail="The payment page could not be opened. Please try again in a moment.")


async def _create_checkout(body: CheckoutIn, member: dict) -> CheckoutOut:
    if is_paid(member) and member["role"] != "admin":
        raise HTTPException(status_code=409, detail="You already have an active membership")
    s = _stripe()
    customer_id = member.get("stripe_customer_id")
    if not customer_id:
        customer_id = s.Customer.create(email=member.get("email") or None, metadata={"user_id": member["user_id"]}).id
        await db.users.update_one({"user_id": member["user_id"]}, {"$set": {"stripe_customer_id": customer_id}})
    origin = body.origin_url.rstrip("/")
    if not origin.startswith(("https://", "http://localhost")):
        raise HTTPException(status_code=422, detail="Invalid return address")
    session = s.checkout.Session.create(
        mode="payment",
        customer=customer_id,
        client_reference_id=member["user_id"],
        line_items=[{"price_data": {"currency": "usd", "unit_amount": LIFETIME_CENTS,
                                    "product_data": {"name": "The Adjutant - lifetime access (one-time)",
                                                     "tax_code": TAX_CODE}}, "quantity": 1}],
        payment_intent_data={"metadata": {"user_id": member["user_id"]}},
        metadata={"user_id": member["user_id"], "plan": "lifetime"},
        success_url=f"{origin}/membership/success?session_id={{CHECKOUT_SESSION_ID}}",
        cancel_url=f"{origin}/membership?canceled=1",
    )
    await db.payment_transactions.insert_one({
        "session_id": session.id, "user_id": member["user_id"], "amount": LIFETIME_CENTS / 100, "currency": "usd",
        "status": "initiated", "payment_status": "pending", "created_at": datetime.now(timezone.utc)})
    return CheckoutOut(checkout_url=session.url, session_id=session.id)


class StatusOut(BaseModel):
    session_id: str
    status: str
    payment_status: str


@router.get("/billing/status/{session_id}", response_model=StatusOut)
async def checkout_status(session_id: str, member: dict = Depends(current_member)):
    rec = await db.payment_transactions.find_one({"session_id": session_id, "user_id": member["user_id"]}, {"_id": 0})
    if not rec:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if rec["payment_status"] != "paid":
        s = _stripe()
        sess = s.checkout.Session.retrieve(session_id)
        if sess.status == "complete" and sess.payment_status == "paid":
            await _grant_lifetime(session_id, member["user_id"])
            rec = await db.payment_transactions.find_one({"session_id": session_id}, {"_id": 0})
        elif sess.status == "expired":
            await db.payment_transactions.update_one({"session_id": session_id}, {"$set": {"status": "expired", "payment_status": "expired"}})
            rec = await db.payment_transactions.find_one({"session_id": session_id}, {"_id": 0})
    return StatusOut(session_id=session_id, status=rec["status"], payment_status=rec["payment_status"])


@router.get("/billing/membership", response_model=Membership)
async def membership(member: dict = Depends(current_member)):
    sub_id = member.get("subscription_id")
    checked = member.get("sub_checked_at")
    if checked and checked.tzinfo is None:
        checked = checked.replace(tzinfo=timezone.utc)
    if sub_id and os.environ.get("STRIPE_API_KEY") and (not checked or (datetime.now(timezone.utc) - checked).total_seconds() > 600):
        try:
            await _sync_subscription(member["user_id"], _stripe().Subscription.retrieve(sub_id))
            member = await db.users.find_one({"user_id": member["user_id"]}, {"_id": 0}) | {"role": member["role"]}
        except stripe.error.StripeError:
            pass
    status = "admin" if member["role"] == "admin" and not member.get("sub_status") else member.get("sub_status") or "none"
    return Membership(status=status, active=is_paid(member), trial_end=member.get("trial_end"),
                      current_period_end=member.get("current_period_end"), cancel_at_period_end=bool(member.get("cancel_at_period_end")))


class PortalOut(BaseModel):
    url: str


@router.post("/billing/portal", response_model=PortalOut)
async def portal(body: CheckoutIn, member: dict = Depends(current_member)):
    if not member.get("stripe_customer_id"):
        raise HTTPException(status_code=404, detail="No billing account yet")
    sess = _stripe().billing_portal.Session.create(customer=member["stripe_customer_id"], return_url=f"{body.origin_url.rstrip('/')}/settings")
    return PortalOut(url=sess.url)


@router.post("/webhook/stripe")
async def stripe_webhook(request: Request):
    secret = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
    if not secret:
        raise HTTPException(status_code=503, detail="Webhook secret not configured")
    s = _stripe()
    try:
        event = s.Webhook.construct_event(await request.body(), request.headers.get("stripe-signature", ""), secret)
    except (ValueError, stripe.error.SignatureVerificationError):
        raise HTTPException(status_code=400, detail="Invalid signature")
    obj = event["data"]["object"]
    if event["type"] == "checkout.session.completed" and obj.get("mode") == "payment" and obj.get("payment_status") == "paid":
        uid = (obj.get("metadata") or {}).get("user_id")
        if uid:
            await _grant_lifetime(obj["id"], uid)
    elif event["type"].startswith("customer.subscription."):
        uid = (obj.get("metadata") or {}).get("user_id")
        if uid:
            await _sync_subscription(uid, obj)
    return {"received": True}
