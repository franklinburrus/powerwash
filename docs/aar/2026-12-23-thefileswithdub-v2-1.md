# AAR — `thefileswithdub.com` v2.1 & Powerwash `v2.0.0` Rollout (2026-12-23)

## Summary
- **Site:** `https://thefileswithdub.com` (`thefileswithdub-v2`, commit `b60ea64`, Worker version `3f90152c-c890-48aa-865c-0534b6aad845`, pure static assets)
- **Powerwash Version:** `v2.0.0` (`main` @ `1dbed0f`)
- **Powerwash Score Progression:** `43% (3/7)` → `86% (6/7, env(safe-area-inset-*) false positive)` → **`100% (7/7) — GATE: PASS`** (`exit 0`)

## Hits (What Worked)
- Built and shipped **Powerwash** `v1.0.0` → `v1.1.0` (`--scope web | email`) → `v1.2.0` (`%` Score + auto-clone + owner-notes pause) → **`v2.0.0`** (15 measurable binary rules: 8 static + 6 `--browser` + 1 `--url`; subjective rules removed).
- Fixed `PW-COPY-01` false positive (`env(safe-area-inset-*)` ignored while bare `safe-area` still caught) with regression tests passing.
- Remediated all real site findings on `the-files-with-dub` (`b60ea64`): plain copy, removed 72× repeated `replay-card.svg`, dynamic counters (`25 clips` / `80 broadcasts`), removed decorative `File 001` & `01/02/03` prefixes, single-row `44px` 1-word `/files` filter pills, logos optimized `<= 25.9 KB`, `grain.webp` `2.4 KB`, route-scoped 30-day `Cache-Control`, inlined CSS.
- Verified rendered checks via Chrome DevTools MCP (`0` overflow, 1-row pills, single-line nav, aligned `[1931, 1931, 1931]` footers, `0` console errors/warnings).
- Deployed cleanly from disk via `wrangler deploy` (73 files uploaded + 1 deduplicated in `2.23s`), clearing stale `raw_run_worker_first` override.

## Misses (What Didn't)
1. Initial test run scanned a legacy GitHub repo instead of the active v2.1 local repo.
2. Private `powerwash` repo returned `HTTP 403` in isolated conversation VMs lacking integration token scope.
3. `PW-COPY-01` fired 39× false positives on CSS `env(safe-area-inset-*)` rules required for iOS safe areas.
4. `enforce_admins: true` + `require_code_owner_reviews: true` blocked agent merges after chat approval.
5. Remote MCP inline base64 uploads could not safely finalize ~2.7 MB across 48 changed static assets.
6. Playwright was absent in the target VM (`--browser` exited `1`, fell back to Chrome DevTools MCP).
7. Bing Webmaster Tools returned `Feed url is not part of the site` when `www` or a non-matching property was selected instead of the canonical apex property.

## Rule Adjustments Applied
- Made `franklinburrus/powerwash` public (strictly no PII, API keys, or credentials in `docs/aar/` or fixtures) and added auto-clone bootstrap in `~/.gemini/AGENTS.md`.
- Enforced measurable-only rubric: *"If it can't be measured, don't put it in the rubric."*
- Relaxed `require_code_owner_reviews` / `enforce_admins` so PRs merge on chat approval while keeping `allow_force_pushes: false` and `allow_deletions: false`.
- Standard self-cleaning loop: Build → Powerwash `%` Score → pause for owner notes → fold new measurable gaps into a Powerwash PR *before* patching → fix & re-run to `100% PASS` → `wrangler deploy`.
- Always verify search-console property matches canonical `301` apex target.
