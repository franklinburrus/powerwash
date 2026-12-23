# DESIGN LANGUAGE (v1.1.0)

> **LOCKED — edit only via PR approved by @franklinburrus**

Distilled from `learnaboutflower`, `intelligentartlab`, `thefileswithdub`, and the OTBC Drop Alert Email AAR (`docs/aar/2026-12-23-otbc-drop-alert-email.md`).

Scope tags: **[Web]** · **[Email]** · **[Both]**

---

## Always Include

- **Plain human voice** — direct, grounded copy written for real readers (`PW-COPY-02` **[Both]**).
- **Distinct brand soul** — typography, palette, and texture unique to the property; matte finishes (`RULE-023`) and crisp mark separation (`PW-LAYOUT-01` **[Both]**).
- **Canonical brand & product media lock** — headers/cards render the exact production logo asset (never a redrawn placeholder) and retain required product thumbnails (`PW-ASSET-01` **[Both]**).
- **Deep-link & gate persistence** — product/card deep-links use query-parameter persistence (e.g., `?strain=<slug>#strain-<slug>`) and scroll cleanly to the target item after passing age gates, curtains, or SPA hydration (`PW-LINK-01` **[Both]**).
- **Viewport & tap-target discipline** — verify at `375–390px` (and `~310–330px` inner card width for Gmail mobile), `>= 44x44px` touch targets (buttons + unsubscribe), aligned sibling footers/CTAs, and `0` horizontal overflow; for **[Email]**, use inline CSS and full-width bottom-stacked CTAs when product thumbnails sit beside card copy (`PW-MOBILE-03` **[Both]**).
- **Single-line desktop navigation** at `1280px+` (`PW-MOBILE-02` **[Web]**).
- **Single-row 1-word `white-space: nowrap` filter pills** on `390px` mobile (`PW-MOBILE-01` **[Web]**).
- **Live RSS/API feeds** where feeds are promised — real data, real freshness (`PW-LIVE-01` **[Web]**).
- **Lightweight assets** — logos `<= 28 KB`, grain/noise textures `<= 5 KB`, zero `.map` files in `dist/` (`PW-PERF-01` **[Web]**).
- **Route-scoped `_headers`** — explicit `Cache-Control` per path prefix, never wildcard `/*` concatenation (`PW-PERF-02` **[Web]**).
- **Safe external links** — every `target="_blank"` includes `rel="noopener noreferrer"` (`PW-SEO-01` **[Both]**).
- **Canonical SEO & bot hygiene** — `RULE-019` safe-area lock, `www -> apex` 301 matching canonical, `sbfm_verified_bots: allow` (`PW-SEO-02` **[Web]**).
- **Native 120Hz scroll feel** — `scale(1)` and `opacity: 1` at rest (`PW-PERF-03` **[Web]**).

## Always Take Away

- **Banned internal/jargon strings** — `hairline ledger`, `YouTube desk`, `anti-boxy`, `matte obsidian`, `safe-area`, `RULE-`, `zero agency fluff`, `evidence-backed`, `(DRAFT)`, `custom-domains.chatgpt.site`, `while updates recover`, `calendly.com` (`PW-COPY-01` **[Both]**).
- **Leaked literal Markdown** — `*`, `**`, or backticks rendered in visible HTML text nodes (`PW-COPY-01` **[Both]**).
- **Redundant badge/taxonomy noise** — `NEW · ` prefixes when the drop header already announces drops, and verbose `-DOM` subtype suffixes (`PW-COPY-01` **[Both]**).
- **Static fake counters** — `SHOWING X OF X` (`PW-CHROME-02` **[Both]**).
- **Meaningless decorative indices** — `01` / `02` / `03` or `FILE 001` chrome (`PW-CHROME-01` **[Both]**).
- **Dead static boxes** posing as live feeds — wire a real feed or cut the box (`PW-LIVE-01` **[Web]**).
- **Source maps (`.map`)** in production `dist/` (`PW-PERF-01` **[Web]**).

## Always Avoid

- **Repeated filler imagery** — same `<img>` `src` more than 3x on a single page (`PW-FILLER-01` **[Both]**) or oversized header logos reused as filler (`PW-FILLER-02` **[Both]**).
- **Redrawn placeholder logos** or stripped product thumbnails in drop/alert cards (`PW-ASSET-01` **[Both]**).
- **Bare hash-only product deep-links** that drop readers on the homepage after age gates or SPA hydration (`PW-LINK-01` **[Both]**).
- **External stylesheets or sub-44px CTA/unsubscribe targets** in HTML emails (`PW-MOBILE-03` **[Email]**).
- **Wildcard `/*` `Cache-Control`** in `_headers` causing unintended header concatenation (`PW-PERF-02` **[Web]**).
- **Glossy/plastic AI tropes** or muddy mark lockups that collapse brand identity (`PW-LAYOUT-01` **[Both]**).
- **Broken links, missing images, console errors, or unintended DNS/mail changes** (`PW-SAFE-01` **[Both]**).
- **Direct edits to this policy without review** — `main` requires PR + `@franklinburrus` Code Owner approval.
