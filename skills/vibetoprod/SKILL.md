---
name: vibetoprod
description: "Audit a repository or git diff for production readiness (0-100 score across 6 pillars), catch leaked secrets, unsafe CORS, SQL injection, missing rate limits, and weak error handling at zero token cost, then guide safe step-by-step hardening before launch. Use when the user asks to check if an app is production ready, run /vibetoprod, harden a vibe-coded app, or generate PROD_CHECKLIST.md. Do NOT use for general feature coding, UI styling, or stripping AI boilerplate comments."
---

# VibeToProd (`/vibetoprod`)

Follow this deterministic, read-only-first hardening workflow:

1. **Run the Deterministic Audit First (Zero Token Cost):**
   - For a full repo check: run `npx --yes vibe-to-prod audit --format text --fail-on none`
   - For changed files only: run `npx --yes vibe-to-prod diff --format text --fail-on none`
   - For a shareable checklist: run `npx --yes vibe-to-prod checklist --fail-on none`
   *(If `node ./dist/cli.js` exists inside the `vibe-to-prod` repo itself, prefer running it directly.)*

2. **Present the Scorecard Clearly:**
   - Show the **0–100 Prod-Ready Score**, **Grade (`A`–`F`)**, **Ship Status**, and counts of `CRITICAL`, `HIGH`, `MEDIUM`, and `LOW` findings.
   - Group findings by severity starting with **CRITICAL Ship Blockers** (`file:line`, why it breaks in production, and exact fix recipe).
   - Never print unredacted secret values.

3. **Guide Hardening Safely (Never Break Working Features):**
   - Ask the user for confirmation before editing files—unless they explicitly asked to apply fixes immediately.
   - Apply fixes in priority order: **CRITICAL → HIGH → MEDIUM**.
   - Prefer minimal, stack-idiomatic fixes (Zod/Pydantic/DTO validation, `express-rate-limit`/`slowapi`/`AddRateLimiter`, `helmet`/`UseHsts`, parameterized queries, `SIGTERM`/`lifespan`, `/health` probe).

4. **Re-Audit & Verify:**
   - After applying approved fixes, re-run `npx --yes vibe-to-prod audit --fail-on none` to confirm the improved 0–100 score and verify tests/typecheck still pass.
