# Rule Lifecycle & Production Floor Sync Contract

## 3-Layer Memory Boundary
- **PowerWash** owns all design & structural UI rules (`rules/checklist.json`, `DESIGN_LANGUAGE.md`).
- **The Ledger** owns Gemini execution & thought-process AARs (cookie-cutter review).
- **The Production Floor Notebook** owns durable architecture, schemas, and handoff specs.

## Rule Promotion Lifecycle (`rules/checklist.json`)
To prevent monotonic checklist bloat and cross-site overfitting:
1. New structural defects enter as `scope: "CANDIDATE"` (warning only on their first new site).
2. Promote to `scope: "GLOBAL_STRUCTURAL"` (binary hard fail) only after catching a real defect on **2 different sites**.
3. Track `hit_count` and `last_triggered` per rule for quarterly pruning.
4. Use `scope: "SITE_TYPE"` for patterns that only apply to specific formats (e.g., editorial reference vs. single-page drop).

## Upstream Sync to Production Floor & Patterns
- `the-production-floor` compiles active rules from `rules/checklist.json` into Stage 3 (`ag-prompt.md` / `AGENTS.md`) so Antigravity stops repeating known structural defects on Pass 1.
- Whenever a rule promotes to `GLOBAL_STRUCTURAL`, re-run `powerwash` against `the-production-floor/patterns/` so stored reusable UI blocks never go stale.
