# powerwash

Zero-dependency Node.js (`>=20`, ESM) binary **PASS / FAIL** quality gate with **40 universal, measurable, site-agnostic rules** and `--profile` scoping.

> **Public repository notice:** Never commit PII, API keys, or private credentials into `docs/aar/` or test fixtures.

## Profiles (`--profile`)

Pass `--profile` (or legacy `--scope web|email`), including comma-separated lists like `--profile web,archive`. Default: `web`.

| Profile | Focus | Key Profile-Specific Rules |
| :--- | :--- | :--- |
| `web` | General websites & web apps | `PW-COPY-04..05`, `PW-MEDIA-01..06`, `PW-HEADER-01`, `PW-MOBILE-01..02`, `PW-NAV-01`, `PW-LAYOUT-01..02`, `PW-DATE-01`, `PW-PERF-01..04`, `PW-SEO-02`, `PW-URL-01` |
| `email` | HTML emails & newsletters | `PW-COMP-03` (unsubscribe), `PW-EMAIL-01` (inline CSS, `<= 600px`, `>= 44px` explicit height), `PW-MOBILE-04` (`310–330px` card width) |
| `archive` | Content / media archives | `PW-COMP-02` (no `.map`, `(DRAFT)`/`LLC TBD`, or `example@`), `PW-DATE-01`, `PW-LAYOUT-01`, `PW-PERF-03` |
| `swiss` | Flat Swiss/editorial grids | `PW-SWISS-01` (zero non-zero `border-radius`, zero `box-shadow`, zero gradients) |

Runtime checks (`mode: "runtime"` in `rules/checklist.json`) run via Playwright / Chrome DevTools and never break static CI.

## Fresh VM Bootstrap

```bash
if [ ! -f /home/antigravity/powerwash/bin/powerwash.mjs ]; then git clone https://github.com/franklinburrus/powerwash.git /home/antigravity/powerwash; else git -C /home/antigravity/powerwash pull --ff-only; fi
```

## Self-Cleaning Loop

1. Run Powerwash on the finished build/email and report the **Powerwash Score (%)** + every finding.
2. Before encoding rules into the PR, pause after presenting the **Powerwash Score (%)** so `@franklinburrus` can add quick owner notes.
3. Branch `feat/aar-<project>-<YYYY-MM-DD>`, archive the AAR under `docs/aar/`, fold both Powerwash findings and owner notes into the rule/fixture update, run `npm test`, and open a PR against `main`. Never auto-merge to `main`.
4. Fix the project and re-run Powerwash until it hits **100% PASS**.

## Usage

```bash
# Self-test (all 40 rules + profile regressions)
node bin/powerwash.mjs --self-test

# Default web profile (zero deps)
node bin/powerwash.mjs /path/to/site/dist

# Comma-separated profiles
node bin/powerwash.mjs --profile web,archive /path/to/site/dist

# Email profile
node bin/powerwash.mjs --profile email /path/to/drop-alert.html

# Optional live URL + feed check
node bin/powerwash.mjs --profile web --url https://example.com --feed-url https://example.com/api/feed /path/to/site/dist
```

Exit codes:
- `0` — `100%` of active static/URL rules passed (`GATE: PASS`).
- `1` — `< 100%` (`GATE: FAIL`) or invalid path/profile.

## Policy & Immutability

`rules/checklist.json` and `DESIGN_LANGUAGE.md` are **LOCKED — edit only via PR approved by `@franklinburrus`**.

## Pre-Build & Production Cutover Gate

See [`docs/PRE_BUILD_AND_CUTOVER_GATE.md`](docs/PRE_BUILD_AND_CUTOVER_GATE.md) for the `OWNER_OVERRIDE: true` Pre-Build Manifest contract and hard cutover gate blocking `PUBLIC_LAUNCH=true` or custom domain binding until `1280x800` desktop screenshots, `390x844` mobile screenshots, and a photo-caption contact sheet are approved by the owner.
