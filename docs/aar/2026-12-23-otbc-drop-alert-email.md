# Powerwash Design AAR — Only The Best Club Drop Alert Email (2026-12-23)

* **Asset / Version:** Only The Best Club (`onlythebestclub.com`) Cloudflare Workers + D1 Drop Alert HTML Email (v4 -> Post-Powerwash -> Final Shipped)
* **Baseline Ruleset:** Powerwash v1.0.0 + Operator & Design Taste Dossier
* **Target Viewports Verified:** iPhone Gmail (390px viewport / ~310–330px inner card width), Desktop (600px email preview)
* **Invariants / Automated Gates Preserved:** Cloudflare Workers + D1 native pipeline, immutable drop-lock checks, required brand colors, canonical `otb-logo.webp` asset, Signal ordering details, one-click unsubscribe URL

## 1. Pre-PowerWash Baseline
* **PW-CHROME-02 (Fail):** Loud numeric catalog counter headline (`6 NEW ADDITIONS`).
* **PW-COPY-02 (Fail):** Inconsistent all-caps strain name (`OTB GUMBO`) alongside Title Case strains.
* **PW-LAYOUT-01 / Dossier §3 (Fail):** Harsh pure white text on brownish charcoal surfaces; muddy amber-tinted fills on Direct Club Pricing box and Treat badges.
* **PW-MOBILE-03 (Fail):** `View →` buttons and unsubscribe link below 44px minimum tap target.
* **PW-SEO-01 (Fail):** 10 external links missing `rel="noopener noreferrer"`.
* **Functional Guardrails Preserved:** Drop-lock automated checks and inbox delivery passed.

## 2. Post-PowerWash Changes Applied
* Replaced `6 NEW ADDITIONS` with calm `Fresh Additions` headline (`PW-CHROME-02`).
* Normalized `OTB GUMBO` to `OTB Gumbo` (`PW-COPY-02`).
* Shifted surfaces to matte obsidian with gold borders and soft pearl inks; removed muddy brown-amber fills (`PW-LAYOUT-01`, Dossier §3).
* Raised `View →` buttons and unsubscribe tap targets to `>= 44px` (`PW-MOBILE-03`).
* Added `rel="noopener noreferrer"` to all 10 external links (`PW-SEO-01`).
* Scaled down top emblem so the headline led (`PW-FILLER-02`).
* Re-ran automated drop-lock gate: all checks green.

## 3. Real-Device Audit & Operator Corrections After PowerWash
* **Restored bud thumbnails:** Text-only layout dropped flower photos; restored compact 68px vertically centered thumbnails on card left. *(Gap Tag: Asset Mismatch)*
* **Swapped redrawn crest for live logo:** Early mockup redrew a generic crest instead of `otb-logo.webp`; locked live emblem. *(Gap Tag: Asset Mismatch)*
* **Two-row mobile card + full-width CTA:** iPhone Gmail (~310–330px card width) squeezed text beside thumbnails and left `View →` off-center; rebuilt as a two-row mobile-first card with 68px thumbnail + generous copy on top and symmetrical full-width `View →` button across the bottom. *(Gap Tag: Rule Ambiguity / Scope Gap)*
* **Copy & badge tightening:** Removed redundant `NEW · ` prefix (header already announces drops), tightened `Fresh Additions` to `New Arrivals`, and stripped `-DOM` so badges read `INDICA`, `SATIVA`, or `HYBRID`. *(Gap Tag: Copy Sharpening)*
* **Stripped leaked Markdown:** Caught and removed literal `*Treat*` Markdown asterisks in live badge text. *(Gap Tag: Missing Rule)*
* **Fixed deep-link routing through 21+ age gate:** Simple hash links were wiped by SPA hydration and the 21+ age gate, dropping readers on the homepage; switched links to `?strain=<slug>#strain-<slug>`, persisted target across the age gate, and smoothly scrolled to the clicked strain. *(Gap Tag: Missing Rule)*

## 4. Pre / Post / Final Comparison Table

| Attribute | Pre-PowerWash | Post-PowerWash | Final Shipped |
| :--- | :--- | :--- | :--- |
| Headline / Copy | `6 NEW ADDITIONS`; `OTB GUMBO` | `Fresh Additions`; `OTB Gumbo` | `New Arrivals`; `OTB Gumbo` |
| Palette / Contrast | Pure white on brown-charcoal; muddy amber boxes | Matte obsidian, gold borders, soft pearl ink | Preserved |
| Brand Asset / Logo | Generic redrawn crest in mockup | Emblem scaled down | Live `otb-logo.webp` locked |
| Card Media / Layout | Text-only cards | Text-only cards | 68px centered bud thumbnail + 2-row mobile card |
| Badges / Taxonomy | `NEW · `, `-DOM`, amber `Treat` | Matte `Treat` | `INDICA` / `SATIVA` / `HYBRID` (no `NEW · ` or `-DOM`) |
| Touch Targets / Links | `< 44px` targets; missing `noopener noreferrer`; broken hash links | `>= 44px` targets; `rel="noopener noreferrer"` on 10 links | Full-width `View →` + `?strain=<slug>#strain-<slug>` gate persistence |
| Mobile Viewport / Wrapping | Desktop-proportioned preview | Desktop-proportioned preview | Verified on iPhone Gmail (310–330px card width) |
| Rendered Markup Hygiene | Leaked `*Treat*` Markdown | Leaked `*Treat*` Markdown | Zero literal Markdown artifacts |

## 5. Promoted Rules (v1.1.0)
* `PW-COPY-01` (Tightened — Both, Automated)
* `PW-MOBILE-03` (Tightened — Both / Email sub-checks, Manual + Automated)
* `PW-ASSET-01` (New — Both, Manual)
* `PW-LINK-01` (New — Both, Manual + Automated)
