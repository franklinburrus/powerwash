# powerwash

Zero-dependency Node.js (`>=20`, ESM) binary **PASS / FAIL** quality gate for static site `dist/` builds and HTML email templates.

## Fresh VM Bootstrap

If `/home/antigravity/powerwash/bin/powerwash.mjs` is missing, clone `https://github.com/franklinburrus/powerwash.git` to `/home/antigravity/powerwash` (or `git -C /home/antigravity/powerwash pull --ff-only` if present) before running Powerwash:

```bash
if [ ! -f /home/antigravity/powerwash/bin/powerwash.mjs ]; then git clone https://github.com/franklinburrus/powerwash.git /home/antigravity/powerwash; else git -C /home/antigravity/powerwash pull --ff-only; fi
```

## Self-Cleaning Loop

1. Run Powerwash on the finished build/email and report the **Powerwash Score (%)** + every finding.
2. Before encoding rules into the PR, pause after presenting the **Powerwash Score (%)** so `@franklinburrus` can add quick owner notes on anything he spots.
3. For any new gap Powerwash didn't already catch (or any repeatable AAR learning), branch `feat/aar-<project>-<YYYY-MM-DD>`, archive the AAR under `docs/aar/`, fold **both** the Powerwash findings and `@franklinburrus`'s notes into the rule/fixture update, run `npm test`, and open a PR against `main` *before* patching the project. Never auto-merge to `main`.
4. Fix the project and re-run Powerwash until it hits **100% PASS**.

## Usage

Run the built-in self-test (web + email fixtures):

```bash
node bin/powerwash.mjs --self-test
```

Scan a built site directory (default `--scope web`):

```bash
node bin/powerwash.mjs /path/to/site/dist
```

Scan an HTML email template or directory with email-applicable rules (omits web-only `_headers`, source maps, and PWA/SEO rules):

```bash
node bin/powerwash.mjs --scope email /path/to/drop-alert.html
```

Exit codes:
- `0` — All automated rules in the active scope passed (remaining manual checklist is printed).
- `1` — Any automated rule failed, or the target path/scope is invalid.

## Reusable CI Workflow

Call [`templates/powerwash-workflow.yml`](templates/powerwash-workflow.yml) from any site or email repository. It checks out `franklinburrus/powerwash` into `.powerwash` and runs:

```bash
node .powerwash/bin/powerwash.mjs --scope "${scope}" "${dist_path}"
```

## Policy & Immutability

`rules/checklist.json` and `DESIGN_LANGUAGE.md` are **LOCKED — edit only via PR approved by `@franklinburrus`**.

- `CODEOWNERS` enforces `* @franklinburrus`.
- Version bumps and rule promotions are archived under `docs/aar/`.
