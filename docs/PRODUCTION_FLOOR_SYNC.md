# Rule Lifecycle & Production Floor Sync Contract

## 3-Layer Memory Boundary
- **PowerWash** owns all design & structural UI rules (`rules/checklist.json`, `DESIGN_LANGUAGE.md`).
- **The Ledger** owns Gemini execution & thought-process AARs (cookie-cutter review).
- **The Production Floor Notebook** owns durable architecture, schemas, and handoff specs.

## Pre-Build & Cutover Gate Sync
- Before implementation begins, `the-production-floor` runs `PRE_BUILD_GATE` against `pre-build-manifest.yaml` (requiring locked Brand Skin over any flat Swiss cream/white default and explicit `OWNER_OVERRIDE: true` with rationale + sign-off for any retired, swapped, or omitted token, skin, or engine).
- Before `PUBLIC_LAUNCH=true` or custom domain binding, require explicit owner approval of `1280x800` desktop screenshots of every route, `390x844` mobile screenshots of every route, and a photo-caption contact sheet. See [`docs/PRE_BUILD_AND_CUTOVER_GATE.md`](PRE_BUILD_AND_CUTOVER_GATE.md).

## Rule Promotion Lifecycle (`rules/checklist.json`)
To prevent monotonic checklist bloat and cross-site overfitting:
1. New structural defects enter as `scope: "CANDIDATE"` (warning only on their first new site).
2. Promote to `scope: "GLOBAL_STRUCTURAL"` (binary hard fail) only after catching a real defect on **2 different sites**.
3. Track `hit_count` and `last_triggered` per rule for quarterly pruning.
4. Use `scope: "SITE_TYPE"` for patterns that only apply to specific formats (e.g., editorial reference vs. single-page drop).

## Upstream Sync to Production Floor & Patterns
- `the-production-floor` compiles active rules from `rules/checklist.json` into Stage 3 (`ag-prompt.md` / `AGENTS.md`) so Antigravity stops repeating known structural defects on Pass 1.
- Whenever a rule promotes to `GLOBAL_STRUCTURAL`, re-run `powerwash` against `the-production-floor/patterns/` so stored reusable UI blocks never go stale.
