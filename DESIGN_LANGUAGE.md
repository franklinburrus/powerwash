# DESIGN LANGUAGE (v2.1.0)

> **LOCKED — edit only via PR approved by @franklinburrus**

Every rule in `rules/checklist.json` is **binary and objectively measurable**. Subjective guidelines ("brand soul", "plain voice", "120Hz feel") were removed in `v2.0.0`.

Scope tags: **[Web]** · **[Email]** · **[Both]**

---

## Always Pass (Static — Zero Deps)

- **Zero banned strings** (including `broadcast desk`, `FILE 001`, `BLOCK 01`/`02`/`03`; ignoring CSS `env(safe-area-inset-*)` tokens), **zero leaked Markdown** (`*`, `**`, backticks) in rendered HTML text nodes, and **zero redundant badge noise** (`NEW · ` prefix, verbose `-DOM` suffixes) (`PW-COPY-01` **[Both]**).
- **Zero repeated identical `<img>` `src` > 3× per page** and **zero repeated placeholder CSS blocks** (class containing `placeholder` or `thumb-placeholder` > 3×/page) (`PW-FILLER-01` **[Both]**).
- **Zero static `SHOWING X OF X` counters** (`PW-CHROME-02` **[Both]**).
- **Zero `.map` files**; logo assets `<= 28 KB`; grain/noise assets `<= 5 KB` (`PW-PERF-01` **[Web]**).
- **Route-scoped `_headers`** with zero wildcard `/*` `Cache-Control` concatenation (`PW-PERF-02` **[Web]**).
- **Safe external links** — every `target="_blank"` includes `rel` with `noopener` and `noreferrer` (`PW-SEO-01` **[Both]**).
- **Email inline CSS & tap targets** — zero external `<link rel="stylesheet">` and explicit CTA/unsubscribe height `>= 44px` (`PW-MOBILE-03` **[Email]**).
- **Query-persisted deep links** — `#strain-*` links include `?strain=<slug>` (`PW-LINK-01` **[Both]**).

## Always Pass (Rendered Browser — `--browser`)

- **`390×844` filter pills** on ONE horizontal row with `white-space: nowrap` (`PW-BROWSER-01` **[Web]**).
- **`1280×800` header nav** on ONE single horizontal line (`PW-BROWSER-02` **[Web]**).
- **Interactive controls `>= 44×44px`** (`PW-BROWSER-03` **[Both]**).
- **Zero horizontal overflow** at `390×844`, `1280×800`, and `1440×900` (`PW-BROWSER-04` **[Web]**).
- **Sibling card footer / CTA alignment** within `<= 2px` delta (`PW-BROWSER-05` **[Both]**).
- **Zero broken images** (`naturalWidth > 0`) and **zero console errors** (`PW-BROWSER-06` **[Both]**).

## Always Pass (Live URL — `--url`)

- **HTTP `200` + `Cache-Control` header** on target URL and HTTP `200` on live feed endpoint (`PW-URL-01` **[Web]**).
