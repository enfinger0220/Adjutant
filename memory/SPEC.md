# The Adjutant - SPEC

Independent DON/USMC correspondence platform. Phase 1 build.

## Architecture
- System A (AI, backend/routers/ai.py): Gemini 3 Flash via EMERGENT_LLM_KEY. /api/ai/recommend, /ai/draft, /ai/rewrite (JSON), /ai/chat (SSE stream, history in chat_messages). Server-side sensitive-pattern screen (SSN/EDIPI/classification markings) -> 422.
- System B (formatting engine): frontend/src/lib/engine.ts (numbering 1. a. (1) (a), Red Pen `inspect()`, text parser, local classifier) + backend/lib/docgen.py (DOCX w/ native multilevel numbering, continuation header "Subj:" + page number from page 2; PDF via reportlab; TXT).
- System C (knowledge base): backend/lib/knowledge.py (publications, RULES, seed SSIC list, glossary, doc types, tips, FAQs). Rule review states in `rule_reviews` (admin-editable, audited in `audit_log`). All rules default "awaiting_review".

## Data model
- documents: DocumentIn fields (doc_type, title, service, letterhead[], ssic, originator_code, serial, date, sender, recipient, via[], subject, references[], enclosures[], paragraphs[{id,level,text}], signature{name,title,by_direction,by_direction_confirmed,acting}, copy_to[], endorsement_number, basic_letter, review_status, tags, favorite, archived) + id, user_id, version, kb_version, timestamps. Every PUT stores the previous doc in document_versions.
- users: user_id (Clerk), role (admin|member), email, env, profile{}, stripe_customer_id, subscription_id, sub_status, trial_end, current_period_end.

## Auth & access
- Clerk email+password. ADMIN_EMAIL=enfinger0220@gmail.com becomes admin on first verified sign-in.
- Guests: home, builder, editor preview (localStorage draft), local Red Pen on pasted text, templates, library, SSIC. No save/export/AI.
- Members (sub_status trialing|active) or admins: save, versions, DOCX/PDF/TXT export, DOCX upload parse, AI, corrections. Non-paid -> 402.
- Admin page /admin: users/roles, rule review queue, corrections, audit.

## Billing
- POST /api/billing/checkout: Stripe Checkout subscription mode: $4.99/mo recurring (30-day trial) + $9.99 one-time fee charged today. STRIPE_API_KEY = owner's live key (Flow B, raw stripe SDK). Status poll /api/billing/status/{sid}; /api/billing/membership refreshes from Stripe every 10 min; /api/billing/portal; /api/webhook/stripe (needs STRIPE_WEBHOOK_SECRET).

- STATUS: STRIPE_API_KEY not yet provided by owner (deferred) -> /billing/checkout returns 503 "Payments are not configured yet". Admins bypass paywall for testing.

## Phase-2 additions
- Bulk LOA (/bulk, routers/bulk.py POST /api/bulk/zip, paid): master LOA template with {rank} {first_name} {last_name} {event} {accomplishment} {date} {organization}; CSV parsed client-side, auto column mapping, sensitive columns (ssn/edipi/dob...) blocked; ZIP of one .docx per row + _INDEX.txt; optional save to My Documents. Max 200 rows.
- Decision paper (/decision, /decision/:id): doc_type "decision_paper" with `decision` object (decision_required, purpose, background, facts[], assumptions[], alternatives[{title,description,advantages,disadvantages,cost}], personnel, risks, coordination, recommendation, decision_date, options[]). Paragraphs composed deterministically by composeDecision(); export prints "DECISION PAPER", For:/From:/Subj:, and an always-unselected DECISION block. AI "Polish wording" (members) uses /ai/rewrite with user accept.
- Information paper (/info-paper, /info-paper/:id): doc_type "info_paper" with `info` object (purpose, key_points[], discussion, way_ahead). composeInfo() builds PURPOSE / KEY POINTS / DISCUSSION / WAY AHEAD paragraphs; export prints "INFORMATION PAPER", From:/For:/Subj:, no decision block. Same optional AI Polish wording (members). GUIDED_PATH in engine.ts routes guided doc types (decision_paper, info_paper) away from the general builder/editor.

## Routes (frontend)
/, /create (guided builder ?type=&q=), /editor, /editor/:id, /documents, /templates, /assistant, /inspector, /library (?tab=ssic), /settings, /membership, /membership/success, /admin, /status, /legal/:page, /sign-in, /sign-up
