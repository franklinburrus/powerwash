# powerwash

Zero-dependency Node.js (`>=20`, ESM) binary **PASS / FAIL** quality gate for static site `dist/` builds.

## Fresh VM Bootstrap

On any fresh AG VM where `/home/antigravity/powerwash` is not yet cloned:

```bash
if [ ! -d /home/antigravity/powerwash ]; then git clone https://github.com/franklinburrus/powerwash.git /home/antigravity/powerwash; fi
```

If already present, update with `git -C /home/antigravity/powerwash pull --ff-only`.

## Usage

Run the built-in self-test:

```bash
node bin/powerwash.mjs --self-test
```

Scan a built site directory:

```bash
node bin/powerwash.mjs /path/to/site/dist
```

Exit codes:
- `0` — All automated rules passed (remaining manual checklist is printed).
- `1` — Any automated rule failed, or the target directory is invalid.

## Reusable CI Workflow

Call [`templates/powerwash-workflow.yml`](templates/powerwash-workflow.yml) from any site repository after building `dist/`. It checks out `franklinburrus/powerwash` into `.powerwash` and runs:

```bash
node .powerwash/bin/powerwash.mjs ./dist
```

## Policy & Immutability

`rules/checklist.json` and `DESIGN_LANGUAGE.md` are **LOCKED — edit only via PR approved by `@franklinburrus`**.

- `CODEOWNERS` enforces `* @franklinburrus`.
- `main` branch protection requires a pull request and Code Owner review before merging.
