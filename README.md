# powerwash

Zero-dependency Node.js (`>=20`, ESM) binary **PASS / FAIL** quality gate for static site `dist/` builds and HTML email templates.

## Fresh VM Bootstrap

On any fresh AG VM where `/home/antigravity/powerwash` is not yet cloned:

```bash
if [ ! -d /home/antigravity/powerwash ]; then git clone https://github.com/franklinburrus/powerwash.git /home/antigravity/powerwash; fi
```

If already present, update with `git -C /home/antigravity/powerwash pull --ff-only`.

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
