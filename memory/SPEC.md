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
- Point paper (/point-paper, /point-paper/:id): doc_type "point_paper" with `point` object (bottom_line, points[{text, subs[]}]). composePoint() -> "BOTTOM LINE: ..." + bullets; exports/preview use bullets (para_labels / paraLabels) instead of 1. a. numbering. Prints "POINT PAPER", From/For/Subj.
- One-page limit: POST /api/documents/page-count (DocumentIn -> {pages}) renders the PDF and counts pages. Info and point papers show a warning on the export step and confirm() before export/Drive upload when pages > 1.
- Google Drive (routers/drive.py, per-member OAuth, scope drive.file): GET /api/drive/status, GET /api/drive/connect?return_to=, GET /api/drive/callback (state in drive_oauth_states, 15 min), POST /api/drive/upload/{doc_id}/{docx|pdf} (staff papers only, uploads into folder "The Adjutant"), DELETE /api/drive/connection (member-triggered revoke). Tokens Fernet-encrypted in drive_credentials. Needs GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in backend/.env; without them the UI shows "not set up yet" and endpoints return 503. Redirect URI to register: <origin>/api/drive/callback (shown in /drive/status).
- Awards space (/awards hub, /awards/new?kind=, /awards/:id): doc_type "award" with `award` object (kind coc|mast|nam|ncm|msm, rank, name, pronoun, unit, billet, period_from/to, occasion, accomplishments[], impact, citation). Hub also links LOA (/create?type=loa) and Bulk LOAs. Limits in backend/lib/awards.py LIMITS (GET /api/awards/limits): NAM/NCM 1,250 chars ALL CAPS, MSM 1,670 chars standard case (MARADMIN 093/25), Cert Comm 10 lines landscape ALL CAPS, Meritorious Mast 14 lines portrait (command orders; ~lines at 90/65 chars per line). SOA page limits NAM 1, NCM/MSM 2. POST /api/awards/check returns {chars, lines, soa_pages, ok, problems}. Export (/documents/{id}/export, drive upload) returns 422 unless it fits (block-until-fits); drafts can always be saved. composeCitation() builds deterministic starter wording; AI Polish asks to tighten under the limit. Exports: SOA page (Times) + citation page (Courier New 12).
- Award due-date tracker (/awards/tracker, routers/tracker.py, models/tracker.py): members add Marines (rank, name, unit, award loa|coc|mast|nam|ncm|msm, end_of_tour YYYY-MM-DD, status pending|submitted) by hand or CSV (POST /api/tracker/bulk; SSN/EDIPI rejected 422). due_date = end_of_tour - lead_days[award]; buckets overdue / due_soon (<=30 days) / upcoming / submitted, computed server-side from lib/dates today_iso(). Default lead days: loa 14, coc 30, mast 30, nam 60, ncm 60, msm 90 (editable, PUT /api/tracker-settings, also weekly_email toggle). DELETE is soft (archived=true). "Start write-up" opens /awards/new prefilled (rank, name, unit, period to) and links the saved draft (POST /api/tracker/{id}/link/{doc_id}).
- Weekly email: .emergent/crons.yml "award-reminders" Mondays 13:00 UTC -> POST /api/cron/award-reminders (Bearer WEBHOOK_CRON_SECRET, idempotent on X-Webhook-Id via cron_runs, work in background). Sends each member with weekly_email on a digest of overdue/due-soon items to their sign-in email via Emergent-managed email (lib/email.py, EMAIL_FROM_NAME "The Adjutant"). POST /api/tracker/test-email sends the member's own digest now.
