# Powerwash AAR — Tailwind v4 Escaped `safe-area` & `RULE-008` Media Ceilings (2026-12-27)

* **Source Site:** Only The Best Club (`franklinburrus/Only-The-Best`, `main @ 91437c2`)
* **Trigger:** Live static gate run (`node bin/powerwash.mjs --profile web /Users/frank/Documents/Only-The-Best/dist`) during CI integration (`2026-12-27_wire_powerwash_into_otb_ci_run`).

## 1. Root Causes Found
1. **`PW-COPY-01` False Positive on Tailwind v4 Escaped Selector:**
   * `src/components/InstallBanner.tsx:58` uses `bottom-[calc(84px+env(safe-area-inset-bottom))]`, which Tailwind v4 compiles to `.bottom-\[calc\(84px\+env\(safe-area-inset-bottom\)\)\]{bottom:calc(84px + env(safe-area-inset-bottom))}`.
   * `stripCssSafeAreaEnvTokens()` only stripped unescaped `env(safe-area-inset-*)`, leaving escaped `env\(safe-area-inset-bottom\)` in compiled CSS and triggering a false `"safe-area"` hit.
2. **`PW-PERF-03` Clash with Active `RULE-008` (`<25 MB` Cloudflare-Safe 4K Masters):**
   * `RULE-008` (`gen-lang-client-0191792810.ledger.rules`) and `Only-The-Best/scripts/verify-catalog.mjs:12` enforce `MAX_MEDIA_BYTES = 25,690,112` (`24.5 MiB`) for 4K `.webp`/`.mp4` masters while keeping card thumbnails `< 150 KB` (`< 250 KB`).
   * Prior `PW-PERF-03` caps (`maxRasterBytes = 512,000`, `maxVideoBytes = 15,728,640`) failed `20` intentional 4K `.webp` masters (`696 KB`–`3.0 MB`) and `media/dumbo-film.mp4` (`20.9 MB`).

## 2. Changes Applied
* Updated `stripCssSafeAreaEnvTokens()` in `bin/powerwash.mjs` to strip both unescaped `env(safe-area-inset-*)` and Tailwind-escaped `env\(safe-area-inset-*\)` tokens while preserving bare `"safe-area"` prose detection.
* Aligned `PW-PERF-03` thresholds in `rules/checklist.json` & `bin/powerwash.mjs`: `maxVideoBytes = 25,690,112` (`24.5 MiB`), `maxRasterBytes = 4,194,304` (`4 MiB` for 4K masters), and added explicit `maxThumbBytes = 256,000` (`250 KB`) for `thumbs/` and `*-card.*` / `*-thumb.*` assets.
* Added regression fixture `tests/fixtures/tailwind-safe-area-pass.html` and self-test #11 in `bin/powerwash.mjs`.
