# DESIGN LANGUAGE (v2.1.0)

> **LOCKED — edit only via PR approved by @franklinburrus**

All **36 rules** in `rules/checklist.json` are binary, measurable, and site-agnostic, scoped via `--profile web|email|archive|swiss`.

## Categories

- **Copy & Compliance:** `PW-COPY-01..03`, `PW-COMP-01..03`
- **Media & Filler:** `PW-FILLER-01` (repeated `<img>` `src` **and** repeated CSS placeholder box classes `> 3×/page`), `PW-MEDIA-01..05`
- **Layout, Mobile & Nav:** `PW-MOBILE-01..04`, `PW-NAV-01`, `PW-LAYOUT-01..02`, `PW-DATE-01`
- **Typography, Color & Motion:** `PW-TYPE-01..03`, `PW-MOTION-01`, `PW-SWISS-01`, `PW-A11Y-01`
- **Performance, Assets & Caching:** `PW-PERF-01..04`, `PW-SEC-01`
- **SEO, Links & Email:** `PW-SEO-01..02`, `PW-LINK-01`, `PW-EMAIL-01`, `PW-URL-01`

See `rules/checklist.json` for exact thresholds and `mode` (`static` | `runtime` | `url`).
