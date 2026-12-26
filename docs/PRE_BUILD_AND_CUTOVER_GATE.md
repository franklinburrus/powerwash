# Pre-Build Gate & Production Cutover Gate

This contract pairs `franklinburrus/powerwash` with `franklinburrus/the-production-floor` to prevent silent token drift, UI regressions, and premature production launches.

## 1. Pre-Build Manifest & `OWNER_OVERRIDE: true`
Before any code/build execution starts, fill `the-production-floor/templates/pre-build-manifest.yaml` and pass `python3 scripts/pre_build_gate.py <manifest>`.
- Project-locked Brand Skin and design tokens override any flat Swiss cream/white default.
- Any retired, swapped, or omitted design token, brand skin, or engine **requires**:
  - `OWNER_OVERRIDE: true`
  - Written `rationale`
  - Explicit `owner_signoff`

## 2. Hard Production Cutover Gate
`PUBLIC_LAUNCH=true` and custom domain binding remain **BLOCKED** until all three items receive explicit owner approval:
1. **Desktop (`1280x800`) screenshots** of every route.
2. **Mobile (`390x844`) screenshots** of every route.
3. **Photo-caption contact sheet** verifying every unique plate and caption pairing.

## 3. Automated Blind-Spot Rules (v2.2.0)
- `PW-COPY-04` — Zero rendered image filenames (`.jpg`, `.jpeg`, `.png`, `.webp`) leaking into visible UI text.
- `PW-MEDIA-06` — Zero duplicate image URLs/assets rendered `>= 2x` on a page where unique editorial plates are expected (excluding icons/logos/avatars).
- `PW-HEADER-01` — Sticky/fixed headers (`position: sticky` / `position: fixed`) must declare either a solid opaque background or `backdrop-filter` / `-webkit-backdrop-filter` (no bleed-through).
- `PW-COPY-05` — Zero stray UI typos (`- >`, double-leading slash route/token artifacts like `/GL-10 · /ar-sa`).
