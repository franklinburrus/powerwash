# DESIGN LANGUAGE

> **LOCKED — edit only via PR approved by @franklinburrus**

Distilled from `learnaboutflower`, `intelligentartlab`, and `thefileswithdub`.

---

## Always Include

- **Plain human voice** — direct, grounded copy written for real readers (`PW-COPY-02`).
- **Distinct brand soul** — typography, palette, and texture unique to the property; matte finishes (`RULE-023`) and crisp mark separation (`PW-LAYOUT-01`).
- **Single-line desktop navigation** at `1280px+` (`PW-MOBILE-02`).
- **Single-row 1-word `white-space: nowrap` filter pills** on `390px` mobile (`PW-MOBILE-01`).
- **Touch targets `>= 44x44px`**, aligned sibling footers/CTAs, and `0` horizontal overflow on `390x844` (`PW-MOBILE-03`).
- **Live RSS/API feeds** where feeds are promised — real data, real freshness (`PW-LIVE-01`).
- **Lightweight assets** — logos `<= 28 KB`, grain/noise textures `<= 5 KB`, zero `.map` files in `dist/` (`PW-PERF-01`).
- **Route-scoped `_headers`** — explicit `Cache-Control` per path prefix, never wildcard `/*` concatenation (`PW-PERF-02`).
- **Safe external links** — every `target="_blank"` includes `rel="noopener noreferrer"` (`PW-SEO-01`).
- **Canonical SEO & bot hygiene** — `RULE-019` safe-area lock, `www -> apex` 301 matching canonical, `sbfm_verified_bots: allow` (`PW-SEO-02`).
- **Native 120Hz scroll feel** — `scale(1)` and `opacity: 1` at rest (`PW-PERF-03`).

## Always Take Away

- **Banned internal/jargon strings** — `hairline ledger`, `YouTube desk`, `anti-boxy`, `matte obsidian`, `safe-area`, `RULE-`, `zero agency fluff`, `evidence-backed`, `(DRAFT)`, `custom-domains.chatgpt.site`, `while updates recover`, `calendly.com` (`PW-COPY-01`).
- **Static fake counters** — `SHOWING X OF X` (`PW-CHROME-02`).
- **Meaningless decorative indices** — `01` / `02` / `03` or `FILE 001` chrome (`PW-CHROME-01`).
- **Dead static boxes** posing as live feeds — wire a real feed or cut the box (`PW-LIVE-01`).
- **Source maps (`.map`)** in production `dist/` (`PW-PERF-01`).

## Always Avoid

- **Repeated filler imagery** — same `<img>` `src` more than 3x on a single page (`PW-FILLER-01`) or oversized header logos reused as filler (`PW-FILLER-02`).
- **Wildcard `/*` `Cache-Control`** in `_headers` causing unintended header concatenation (`PW-PERF-02`).
- **Glossy/plastic AI tropes** or muddy mark lockups that collapse brand identity (`PW-LAYOUT-01`).
- **Broken links, missing images, console errors, or unintended DNS/mail changes** (`PW-SAFE-01`).
- **Direct edits to this policy without review** — `main` requires PR + `@franklinburrus` Code Owner approval.
