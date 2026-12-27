#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanBlindSpots } from "./checks-blindspots.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const CHECKLIST_PATH = path.join(ROOT_DIR, "rules", "checklist.json");
const BLINDSPOTS_PATH = path.join(ROOT_DIR, "rules", "blindspots.json");

const VALID_PROFILES = new Set(["web", "email", "archive", "swiss"]);

const TEXT_EXTENSIONS = new Set([
  ".html",
  ".htm",
  ".css",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".xml",
  ".txt",
  ".svg",
  ".webmanifest",
]);

const HTML_EXTENSIONS = new Set([".html", ".htm"]);
const CSS_EXTENSIONS = new Set([".css"]);
const RASTER_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif"]);
const IMAGE_EXTENSIONS = new Set([...RASTER_EXTENSIONS, ".gif", ".svg", ".ico"]);
const VIDEO_EXTENSIONS = new Set([".mp4", ".webm"]);

function loadChecklist() {
  return JSON.parse(fs.readFileSync(CHECKLIST_PATH, "utf8"));
}

function loadBlindspots() {
  if (!fs.existsSync(BLINDSPOTS_PATH)) return { rules: [] };
  return JSON.parse(fs.readFileSync(BLINDSPOTS_PATH, "utf8"));
}

function getAllRules(checklist, blindspots = loadBlindspots()) {
  const existingIds = new Set(checklist.rules.map((r) => r.id));
  const extra = (blindspots.rules ?? []).filter((r) => !existingIds.has(r.id));
  return [...checklist.rules, ...extra];
}

export function parseProfiles(raw) {
  const input = (raw ?? "web").trim().toLowerCase();
  if (!input) throw new Error("Profile cannot be empty. Use web, email, archive, or swiss.");
  const list = [...new Set(input.split(",").map((p) => p.trim()).filter(Boolean))];
  for (const p of list) {
    if (!VALID_PROFILES.has(p)) {
      throw new Error(`Invalid profile "${p}". Expected one or more of: web, email, archive, swiss.`);
    }
  }
  return list;
}

function isRuleInProfiles(rule, profiles) {
  const scopes = Array.isArray(rule.scope) ? rule.scope : [rule.scope ?? "web"];
  return scopes.some((s) => s === "both" || profiles.includes(s));
}

function walkFiles(targetPath, baseDir = targetPath, results = []) {
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    const name = path.basename(targetPath);
    return [{ fullPath: targetPath, relPath: name, name }];
  }
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const fullPath = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, baseDir, results);
    } else if (entry.isFile()) {
      const relPath = path.relative(baseDir, fullPath).split(path.sep).join("/");
      results.push({ fullPath, relPath, name: entry.name });
    }
  }
  return results;
}

function stripCssSafeAreaEnvTokens(content) {
  return content.replace(/env\\?\(\s*safe-area-inset-[a-z]+\s*(?:,[^)\\]+)?\\?\)/gi, "");
}

function extractRenderedHtmlText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

function parseDateMs(raw) {
  if (!raw) return null;
  const isoMatch = raw.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    const ms = Date.parse(`${isoMatch[1]}T00:00:00Z`);
    return Number.isNaN(ms) ? null : ms;
  }
  const monthMatch = raw.match(
    /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/i
  );
  if (monthMatch) {
    const ms = Date.parse(monthMatch[1]);
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

function checkCopy01(files, checklist, findings) {
  const banned = checklist.bannedStrings.map((s) => ({
    original: s,
    lower: s.toLowerCase(),
  }));
  const boldMarkdownRegex = /\*\*[^*\n]{1,80}\*\*/g;
  const italicMarkdownRegex = /(?<!\*)\*[A-Za-z0-9][^*\n]{0,60}[A-Za-z0-9]\*(?!\*)/g;
  const singleCharStarRegex = /(?<!\*)\*[A-Za-z0-9]\*(?!\*)/g;
  const backtickMarkdownRegex = /`[^`\n]{1,80}`/g;
  const newPrefixRegex = /\bNEW\s*·\s*/g;
  const domSuffixRegex = /\b[A-Za-z]{2,}-DOM\b/gi;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext) && file.name !== "_headers") continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    const sanitized = stripCssSafeAreaEnvTokens(content).toLowerCase();

    for (const term of banned) {
      if (sanitized.includes(term.lower)) {
        findings.push({
          ruleId: "PW-COPY-01",
          file: file.relPath,
          message: `Found banned string "${term.original}"`,
        });
      }
    }

    if (!HTML_EXTENSIONS.has(ext)) continue;
    const text = extractRenderedHtmlText(content);

    for (const [label, regex] of [
      ["bold Markdown artifact", boldMarkdownRegex],
      ["italic Markdown artifact", italicMarkdownRegex],
      ["backtick Markdown artifact", backtickMarkdownRegex],
      ["redundant badge prefix", newPrefixRegex],
      ["verbose -DOM subtype suffix", domSuffixRegex],
    ]) {
      const m = text.match(regex) || (label === "italic Markdown artifact" ? text.match(singleCharStarRegex) : null);
      if (m) {
        findings.push({
          ruleId: "PW-COPY-01",
          file: file.relPath,
          message: `${label} in rendered HTML text: "${m[0]}"`,
        });
      }
    }
  }
}

function checkCopy02(files, findings) {
  const labelRegex = /\b(?:FILE\s+\d{3}|BLOCK\s+0[1-9])\b/gi;
  const standaloneIndexRegex = /<(?:span|small|div)\b[^>]*>\s*0[1-9]\s*<\/(?:span|small|div)>/gi;
  const metaJargonRegex = /\b(?:placeholder copy|lorem ipsum|TODO:|insert copy|(?:hero|card|section)\s+copy)\b/gi;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    const text = extractRenderedHtmlText(content);

    const lbl = text.match(labelRegex);
    if (lbl) {
      findings.push({
        ruleId: "PW-COPY-02",
        file: file.relPath,
        message: `Decorative sequence label found: "${lbl[0]}"`,
      });
    }
    const idx = content.match(standaloneIndexRegex);
    if (idx) {
      findings.push({
        ruleId: "PW-COPY-02",
        file: file.relPath,
        message: `Standalone decorative numeric badge found: "${idx[0]}"`,
      });
    }
    const meta = text.match(metaJargonRegex);
    if (meta) {
      findings.push({
        ruleId: "PW-COPY-02",
        file: file.relPath,
        message: `Meta-jargon / placeholder copy found: "${meta[0]}"`,
      });
    }
  }
}

function checkCopy03(files, findings) {
  const showingRegex = /\bSHOWING\s+(\d+)\s+OF\s+(\d+)\b/gi;
  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext) && ext !== ".js" && ext !== ".mjs" && ext !== ".txt") continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    let match;
    while ((match = showingRegex.exec(content)) !== null) {
      if (match[1] === match[2]) {
        findings.push({
          ruleId: "PW-COPY-03",
          file: file.relPath,
          message: `Static counter "${match[0]}"`,
        });
      }
    }
  }
}

function checkComp01(files, findings) {
  const secretPatterns = [
    ["OpenAI-style key", /\bsk-[A-Za-z0-9]{20,}\b/],
    ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
    ["GitHub PAT", /\bghp_[A-Za-z0-9]{30,}\b/],
    ["Google API key", /\bAIza[0-9A-Za-z\-_]{35}\b/],
    ["Private key header", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ];
  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    for (const [label, regex] of secretPatterns) {
      if (regex.test(content)) {
        findings.push({
          ruleId: "PW-COMP-01",
          file: file.relPath,
          message: `Potential leaked credential detected (${label})`,
        });
      }
    }
  }
}

function checkComp02(files, findings) {
  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (ext === ".map") {
      findings.push({
        ruleId: "PW-COMP-02",
        file: file.relPath,
        message: "Archive build must not include .map source maps",
      });
      continue;
    }
    if (!HTML_EXTENSIONS.has(ext) && ext !== ".txt" && ext !== ".json") continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    if (/\(DRAFT\)|\bLLC\s+TBD\b/i.test(content)) {
      findings.push({
        ruleId: "PW-COMP-02",
        file: file.relPath,
        message: "Archive contains draft legal/LLC marker",
      });
    }
    if (/\bexample@[a-z0-9.-]+\.[a-z]{2,}\b/i.test(content)) {
      findings.push({
        ruleId: "PW-COMP-02",
        file: file.relPath,
        message: "Archive contains placeholder contact email (example@...)",
      });
    }
  }
}

function checkComp03(files, findings) {
  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    if (!/<a\b[^>]*>[\s\S]*?unsubscribe[\s\S]*?<\/a>/i.test(content) && !/href\s*=\s*["'][^"']*unsubscribe/i.test(content)) {
      findings.push({
        ruleId: "PW-COMP-03",
        file: file.relPath,
        message: "Email HTML missing required unsubscribe link",
      });
    }
  }
}

function checkFiller01(files, checklist, findings) {
  const maxImg = checklist.thresholds.maxRepeatedImageOnPage;
  const maxPlaceholder = checklist.thresholds.maxRepeatedPlaceholderOnPage ?? maxImg;
  const imgTagRegex = /<img\b[^>]*>/gi;
  const srcAttrRegex = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
  const classAttrRegex = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
  const placeholderClassRegex = /(?:placeholder|skeleton)/i;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");

    const imgCounts = new Map();
    let match;
    while ((match = imgTagRegex.exec(content)) !== null) {
      const srcMatch = srcAttrRegex.exec(match[0]);
      const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? "").trim();
      if (!src) continue;
      imgCounts.set(src, (imgCounts.get(src) ?? 0) + 1);
    }
    for (const [src, count] of imgCounts.entries()) {
      if (count > maxImg) {
        findings.push({
          ruleId: "PW-FILLER-01",
          file: file.relPath,
          message: `Image src "${src}" repeated ${count}x (max ${maxImg})`,
        });
      }
    }

    const placeholderCounts = new Map();
    let clsMatch;
    while ((clsMatch = classAttrRegex.exec(content)) !== null) {
      const rawClasses = (clsMatch[1] ?? clsMatch[2] ?? clsMatch[3] ?? "").trim();
      if (!rawClasses) continue;
      const seenOnTag = new Set();
      for (const token of rawClasses.split(/\s+/)) {
        if (!placeholderClassRegex.test(token) || seenOnTag.has(token)) continue;
        seenOnTag.add(token);
        placeholderCounts.set(token, (placeholderCounts.get(token) ?? 0) + 1);
      }
    }
    for (const [cls, count] of placeholderCounts.entries()) {
      if (count > maxPlaceholder) {
        findings.push({
          ruleId: "PW-FILLER-01",
          file: file.relPath,
          message: `Repeated CSS placeholder box class ".${cls}" occurred ${count}x (max ${maxPlaceholder})`,
        });
      }
    }
  }
}

function checkMedia01And05(files, activeIds, findings) {
  const imgTagRegex = /<img\b[^>]*>/gi;
  const srcAttrRegex = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
  const altAttrRegex = /\balt\s*=/i;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    let match;
    while ((match = imgTagRegex.exec(content)) !== null) {
      const tag = match[0];
      const srcMatch = srcAttrRegex.exec(tag);
      const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? "").trim();

      if (activeIds.has("PW-MEDIA-05")) {
        if (!src || /^data:image\/svg\+xml/i.test(src)) {
          findings.push({
            ruleId: "PW-MEDIA-05",
            file: file.relPath,
            message: `Empty src or inline SVG placeholder data URI on <img>: ${tag.slice(0, 100)}`,
          });
        }
      }
      if (activeIds.has("PW-MEDIA-01")) {
        if (!src || !altAttrRegex.test(tag)) {
          findings.push({
            ruleId: "PW-MEDIA-01",
            file: file.relPath,
            message: `<img> missing non-empty src or alt attribute: ${tag.slice(0, 100)}`,
          });
        }
      }
    }
  }
}

function checkLayout01(files, findings) {
  const imgSrcRegex = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))[^>]*>/gi;
  const adjacentSameHrefRegex =
    /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>[\s\S]*?<\/a>\s*<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/gi;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");

    const headerMatch = content.match(/<header\b[^>]*>([\s\S]*?)<\/header>/i);
    const mainMatch = content.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    if (headerMatch && mainMatch) {
      const headerLogos = new Set();
      let hm;
      imgSrcRegex.lastIndex = 0;
      while ((hm = imgSrcRegex.exec(headerMatch[1])) !== null) {
        const src = (hm[1] ?? hm[2] ?? hm[3] ?? "").trim();
        if (/logo/i.test(src)) headerLogos.add(src);
      }
      let mm;
      imgSrcRegex.lastIndex = 0;
      while ((mm = imgSrcRegex.exec(mainMatch[1])) !== null) {
        const src = (mm[1] ?? mm[2] ?? mm[3] ?? "").trim();
        if (headerLogos.has(src)) {
          findings.push({
            ruleId: "PW-LAYOUT-01",
            file: file.relPath,
            message: `Duplicate header logo "${src}" rendered inside <main>`,
          });
        }
      }
    }

    let am;
    adjacentSameHrefRegex.lastIndex = 0;
    while ((am = adjacentSameHrefRegex.exec(content)) !== null) {
      const h1 = (am[1] ?? am[2] ?? "").trim();
      const h2 = (am[3] ?? am[4] ?? "").trim();
      if (h1 && h1 === h2) {
        findings.push({
          ruleId: "PW-LAYOUT-01",
          file: file.relPath,
          message: `Adjacent stacked CTA links share identical href "${h1}"`,
        });
      }
    }
  }
}

function checkDate01(files, findings) {
  const featuredAttrRegex = /data-featured-date\s*=\s*(?:"([^"]+)"|'([^']+)')/i;
  const featuredBlockRegex =
    /<(?:section|div|article)\b[^>]*class\s*=\s*["'][^"']*(?:featured|selected-replay)[^"']*["'][^>]*>([\s\S]*?)<\/(?:section|div|article)>/i;
  const feedAttrRegex = /data-feed-date\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;
  const timeTagRegex = /<time\b[^>]*datetime\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/gi;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");

    let featuredMs = null;
    let featuredLabel = "";

    const featAttr = featuredAttrRegex.exec(content);
    if (featAttr) {
      featuredLabel = featAttr[1] ?? featAttr[2] ?? "";
      featuredMs = parseDateMs(featuredLabel);
    } else {
      const featBlock = featuredBlockRegex.exec(content);
      if (featBlock) {
        featuredLabel = featBlock[1].replace(/<[^>]+>/g, " ").trim().slice(0, 60);
        featuredMs = parseDateMs(featuredLabel);
      }
    }
    if (featuredMs === null) continue;

    let maxFeedMs = -Infinity;
    let maxFeedLabel = "";
    for (const rx of [feedAttrRegex, timeTagRegex]) {
      rx.lastIndex = 0;
      let m;
      while ((m = rx.exec(content)) !== null) {
        const raw = (m[1] ?? m[2] ?? "").trim();
        const ms = parseDateMs(raw);
        if (ms !== null && ms > maxFeedMs) {
          maxFeedMs = ms;
          maxFeedLabel = raw;
        }
      }
    }

    if (maxFeedMs > featuredMs) {
      findings.push({
        ruleId: "PW-DATE-01",
        file: file.relPath,
        message: `Stale featured date "${featuredLabel}" is older than newest sibling feed date "${maxFeedLabel}"`,
      });
    }
  }
}

function checkMotion01(files, findings) {
  let hasMotion = false;
  let hasReducedMotion = false;
  let sampleFile = "";

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!CSS_EXTENSIONS.has(ext) && !HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    const target = CSS_EXTENSIONS.has(ext)
      ? content
      : ([...content.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n"));
    if (!target) continue;
    if (/@keyframes\b|\banimation\s*:|\btransition\s*:/i.test(target)) {
      hasMotion = true;
      if (!sampleFile) sampleFile = file.relPath;
    }
    if (/prefers-reduced-motion/i.test(target)) {
      hasReducedMotion = true;
    }
  }

  if (hasMotion && !hasReducedMotion) {
    findings.push({
      ruleId: "PW-MOTION-01",
      file: sampleFile,
      message: "CSS declares animations/transitions without @media (prefers-reduced-motion) handling",
    });
  }
}

function checkSwiss01(files, findings) {
  const radiusRegex = /border-radius\s*:\s*([^;"'\n}]+)/gi;
  const shadowRegex = /box-shadow\s*:\s*([^;"'\n}]+)/gi;
  const gradientRegex = /(?:linear|radial)-gradient\s*\(/gi;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!CSS_EXTENSIONS.has(ext) && !HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");

    let m;
    while ((m = radiusRegex.exec(content)) !== null) {
      const val = m[1].trim().toLowerCase();
      if (val !== "0" && val !== "0px" && val !== "none" && val !== "inherit") {
        findings.push({
          ruleId: "PW-SWISS-01",
          file: file.relPath,
          message: `Non-zero border-radius disallowed in swiss profile: "${val}"`,
        });
      }
    }
    while ((m = shadowRegex.exec(content)) !== null) {
      const val = m[1].trim().toLowerCase();
      if (val !== "none" && val !== "inherit") {
        findings.push({
          ruleId: "PW-SWISS-01",
          file: file.relPath,
          message: `box-shadow disallowed in swiss profile: "${val}"`,
        });
      }
    }
    if (gradientRegex.test(content)) {
      findings.push({
        ruleId: "PW-SWISS-01",
        file: file.relPath,
        message: "Decorative gradient disallowed in swiss profile",
      });
    }
  }
}

function checkPerf01(files, checklist, findings) {
  const { maxLogoBytes, maxGrainBytes } = checklist.thresholds;
  for (const file of files) {
    const lowerName = file.name.toLowerCase();
    const ext = path.extname(lowerName);
    if (ext === ".map") {
      findings.push({
        ruleId: "PW-PERF-01",
        file: file.relPath,
        message: "Source map (.map) must not be shipped in dist",
      });
      continue;
    }
    if (!IMAGE_EXTENSIONS.has(ext)) continue;
    const { size } = fs.statSync(file.fullPath);
    if (lowerName.includes("logo") && size > maxLogoBytes) {
      findings.push({
        ruleId: "PW-PERF-01",
        file: file.relPath,
        message: `Logo asset is ${size} bytes (max ${maxLogoBytes} bytes)`,
      });
    }
    if ((lowerName.includes("grain") || lowerName.includes("noise")) && size > maxGrainBytes) {
      findings.push({
        ruleId: "PW-PERF-01",
        file: file.relPath,
        message: `Grain/noise asset is ${size} bytes (max ${maxGrainBytes} bytes)`,
      });
    }
  }
}

function checkPerf02(files, findings) {
  for (const file of files.filter((f) => f.name === "_headers")) {
    const lines = fs.readFileSync(file.fullPath, "utf8").split(/\r?\n/);
    let currentRoute = null;
    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      if (!/^\s/.test(rawLine)) {
        currentRoute = trimmed;
        continue;
      }
      if (currentRoute === "/*" && /^cache-control\s*:/i.test(trimmed)) {
        findings.push({
          ruleId: "PW-PERF-02",
          file: file.relPath,
          message: `Wildcard '/*' route sets Cache-Control (line ${i + 1}); scope Cache-Control per route`,
        });
      }
    }
  }
}

function checkPerf03(files, checklist, findings) {
  const { maxRasterBytes, maxThumbBytes = 256000, maxPngNonLogoBytes, maxVideoBytes } = checklist.thresholds;
  for (const file of files) {
    const lowerName = file.name.toLowerCase();
    const lowerRel = file.relPath.toLowerCase();
    const ext = path.extname(lowerName);
    const isRaster = RASTER_EXTENSIONS.has(ext);
    const isVideo = VIDEO_EXTENSIONS.has(ext);
    if (!isRaster && !isVideo) continue;
    const { size } = fs.statSync(file.fullPath);
    const isThumb = lowerRel.includes("/thumbs/") || lowerRel.startsWith("thumbs/") || lowerName.includes("-card.") || lowerName.includes("-thumb.");
    if (isRaster && isThumb && size > maxThumbBytes) {
      findings.push({
        ruleId: "PW-PERF-03",
        file: file.relPath,
        message: `Thumbnail asset is ${size} bytes (max ${maxThumbBytes} bytes)`,
      });
    } else if (isRaster && size > maxRasterBytes) {
      findings.push({
        ruleId: "PW-PERF-03",
        file: file.relPath,
        message: `Raster asset is ${size} bytes (max ${maxRasterBytes} bytes)`,
      });
    }
    if (ext === ".png" && !lowerName.includes("logo") && !lowerName.includes("icon") && size > maxPngNonLogoBytes) {
      findings.push({
        ruleId: "PW-PERF-03",
        file: file.relPath,
        message: `Non-logo PNG is ${size} bytes (max ${maxPngNonLogoBytes} bytes; convert to WebP)`,
      });
    }
    if (isVideo && size > maxVideoBytes) {
      findings.push({
        ruleId: "PW-PERF-03",
        file: file.relPath,
        message: `Video asset is ${size} bytes (max ${maxVideoBytes} bytes)`,
      });
    }
  }
}

function checkSec01(files, findings) {
  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    if (/\bhref\s*=\s*["']\s*javascript:/i.test(content)) {
      findings.push({
        ruleId: "PW-SEC-01",
        file: file.relPath,
        message: "Unsafe javascript: URI found in href attribute",
      });
    }
    if (/<(?:script|img)\b[^>]*\bsrc\s*=\s*["']http:\/\/(?!localhost|127\.0\.0\.1)/i.test(content)) {
      findings.push({
        ruleId: "PW-SEC-01",
        file: file.relPath,
        message: "Insecure http:// mixed-content script/img source found",
      });
    }
  }
}

function checkSeo01(files, findings) {
  const anchorRegex = /<a\b[^>]*>/gi;
  const targetBlankRegex = /\btarget\s*=\s*(?:"_blank"|'_blank'|_blank)(?=[\s/>]|$)/i;
  const relAttrRegex = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    let match;
    while ((match = anchorRegex.exec(content)) !== null) {
      const tag = match[0];
      if (!targetBlankRegex.test(tag)) continue;
      const relMatch = relAttrRegex.exec(tag);
      const relValue = (relMatch?.[1] ?? relMatch?.[2] ?? relMatch?.[3] ?? "").toLowerCase();
      const tokens = new Set(relValue.split(/\s+/).filter(Boolean));
      if (!tokens.has("noopener") || !tokens.has("noreferrer")) {
        findings.push({
          ruleId: "PW-SEO-01",
          file: file.relPath,
          message: `target="_blank" anchor missing rel="noopener noreferrer": ${tag.slice(0, 120)}`,
        });
      }
    }
  }
}

function checkSeo02(files, findings) {
  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    if (!/<!doctype html>/i.test(content) || !/<head\b/i.test(content)) continue;
    if (!/<meta\b[^>]*name\s*=\s*["']viewport["'][^>]*viewport-fit\s*=\s*cover/i.test(content)) {
      findings.push({
        ruleId: "PW-SEO-02",
        file: file.relPath,
        message: 'Full HTML document missing viewport-fit=cover in <meta name="viewport">',
      });
    }
    if (!/<link\b[^>]*rel\s*=\s*["']canonical["']/i.test(content)) {
      findings.push({
        ruleId: "PW-SEO-02",
        file: file.relPath,
        message: 'Full HTML document missing <link rel="canonical">',
      });
    }
  }
}

function checkLink01(files, findings) {
  const anchorRegex = /<a\b[^>]*>/gi;
  const hrefAttrRegex = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    let match;
    while ((match = anchorRegex.exec(content)) !== null) {
      const hrefMatch = hrefAttrRegex.exec(match[0]);
      const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "").trim();
      const hashIdx = href.indexOf("#strain-");
      if (hashIdx === -1) continue;
      if (!href.slice(0, hashIdx).includes("?strain=")) {
        findings.push({
          ruleId: "PW-LINK-01",
          file: file.relPath,
          message: `Bare strain fragment link "${href}" lacks ?strain=<slug> query persistence`,
        });
      }
    }
  }
}

function checkEmail01(files, checklist, findings) {
  const minPx = checklist.thresholds.minTouchTargetPx;
  const maxWidthPx = checklist.thresholds.emailPreviewWidthPx;
  const externalStylesheetRegex = /<link\b[^>]*rel\s*=\s*(?:"stylesheet"|'stylesheet'|stylesheet)[^>]*>/gi;
  const controlRegex = /<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  const styleAttrRegex = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
  const heightDeclRegex = /\b(?:min-height|height)\s*:\s*(\d+(?:\.\d+)?)px\b/i;
  const maxWidthDeclRegex = /\bmax-width\s*:\s*(\d+(?:\.\d+)?)px\b/gi;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");

    let linkMatch;
    while ((linkMatch = externalStylesheetRegex.exec(content)) !== null) {
      findings.push({
        ruleId: "PW-EMAIL-01",
        file: file.relPath,
        message: `Email HTML must use inline CSS (found external stylesheet): ${linkMatch[0].slice(0, 100)}`,
      });
    }

    let wm;
    while ((wm = maxWidthDeclRegex.exec(content)) !== null) {
      const px = Number(wm[1]);
      if (px > maxWidthPx) {
        findings.push({
          ruleId: "PW-EMAIL-01",
          file: file.relPath,
          message: `Email container max-width (${px}px) exceeds ${maxWidthPx}px`,
        });
      }
    }

    let match;
    while ((match = controlRegex.exec(content)) !== null) {
      const attrs = match[2] ?? "";
      const innerText = (match[3] ?? "").replace(/<[^>]+>/g, " ").trim();
      const styleMatch = styleAttrRegex.exec(attrs);
      const styleValue = styleMatch?.[1] ?? styleMatch?.[2] ?? "";
      const isUnsubscribe = /unsubscribe/i.test(attrs) || /unsubscribe/i.test(innerText);
      const isButtonLike =
        match[1].toLowerCase() === "button" ||
        /\b(background|border|display\s*:\s*(?:inline-)?block)\b/i.test(styleValue) ||
        /\bview\b/i.test(innerText);
      if (!isUnsubscribe && !isButtonLike) continue;
      const heightMatch = heightDeclRegex.exec(styleValue);
      if (heightMatch && Number(heightMatch[1]) < minPx) {
        findings.push({
          ruleId: "PW-EMAIL-01",
          file: file.relPath,
          message: `Email ${isUnsubscribe ? "unsubscribe link" : "CTA button"} explicit height (${heightMatch[1]}px) is below ${minPx}px minimum tap target`,
        });
      }
    }
  }
}

export async function runUrlChecks(targetUrl, feedUrl, findings) {
  const res = await fetch(targetUrl, { redirect: "follow" });
  if (res.status !== 200) {
    findings.push({
      ruleId: "PW-URL-01",
      file: targetUrl,
      message: `Expected HTTP 200, received ${res.status}`,
    });
  }
  if (!res.headers.get("cache-control")) {
    findings.push({
      ruleId: "PW-URL-01",
      file: targetUrl,
      message: "Missing Cache-Control response header",
    });
  }
  if (feedUrl) {
    const feedRes = await fetch(feedUrl, { redirect: "follow" });
    if (feedRes.status !== 200) {
      findings.push({
        ruleId: "PW-URL-01",
        file: feedUrl,
        message: `Live feed endpoint returned HTTP ${feedRes.status} (expected 200)`,
      });
    }
  }
}

export function scanDist(targetPath, checklist = loadChecklist(), options = {}) {
  const profiles = Array.isArray(options.profiles)
    ? options.profiles
    : parseProfiles(options.profile ?? options.scope ?? checklist.defaultProfile ?? "web");

  const resolvedPath = path.resolve(targetPath);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Target path not found: ${resolvedPath}`);
  }
  const stat = fs.statSync(resolvedPath);
  if (!stat.isDirectory() && !stat.isFile()) {
    throw new Error(`Target path is neither a directory nor a file: ${resolvedPath}`);
  }

  const files = walkFiles(resolvedPath);
  const allRules = getAllRules(checklist);
  const activeStaticRules = allRules.filter(
    (r) => r.mode === "static" && isRuleInProfiles(r, profiles)
  );
  const activeRuntimeRules = allRules.filter(
    (r) => r.mode === "runtime" && isRuleInProfiles(r, profiles)
  );
  const activeIds = new Set(activeStaticRules.map((r) => r.id));
  const findings = [];

  if (activeIds.has("PW-COPY-01")) checkCopy01(files, checklist, findings);
  if (activeIds.has("PW-COPY-02")) checkCopy02(files, findings);
  if (activeIds.has("PW-COPY-03")) checkCopy03(files, findings);
  if (activeIds.has("PW-COMP-01")) checkComp01(files, findings);
  if (activeIds.has("PW-COMP-02")) checkComp02(files, findings);
  if (activeIds.has("PW-COMP-03")) checkComp03(files, findings);
  if (activeIds.has("PW-FILLER-01")) checkFiller01(files, checklist, findings);
  if (activeIds.has("PW-MEDIA-01") || activeIds.has("PW-MEDIA-05")) checkMedia01And05(files, activeIds, findings);
  if (activeIds.has("PW-LAYOUT-01")) checkLayout01(files, findings);
  if (activeIds.has("PW-DATE-01")) checkDate01(files, findings);
  if (activeIds.has("PW-MOTION-01")) checkMotion01(files, findings);
  if (activeIds.has("PW-SWISS-01")) checkSwiss01(files, findings);
  if (activeIds.has("PW-PERF-01")) checkPerf01(files, checklist, findings);
  if (activeIds.has("PW-PERF-02")) checkPerf02(files, findings);
  if (activeIds.has("PW-PERF-03")) checkPerf03(files, checklist, findings);
  if (activeIds.has("PW-SEC-01")) checkSec01(files, findings);
  if (activeIds.has("PW-SEO-01")) checkSeo01(files, findings);
  if (activeIds.has("PW-SEO-02")) checkSeo02(files, findings);
  if (activeIds.has("PW-LINK-01")) checkLink01(files, findings);
  if (activeIds.has("PW-EMAIL-01")) checkEmail01(files, checklist, findings);

  const blindspotIds = ["PW-COPY-04", "PW-COPY-05", "PW-MEDIA-06", "PW-HEADER-01"];
  if (blindspotIds.some((id) => activeIds.has(id))) {
    const blindRes = scanBlindSpots(resolvedPath);
    for (const f of blindRes.findings) {
      if (activeIds.has(f.ruleId)) findings.push(f);
    }
  }

  return computeResult({
    profiles,
    scannedPath: resolvedPath,
    fileCount: files.length,
    findings,
    activeRules: activeStaticRules,
    skippedRuntimeRules: activeRuntimeRules,
  });
}

function computeResult({ profiles, scannedPath, fileCount, findings, activeRules, skippedRuntimeRules = [] }) {
  const totalScopedRules = activeRules.length;
  const failedRuleIds = new Set(
    findings.map((f) => f.ruleId).filter((id) => activeRules.some((r) => r.id === id))
  );
  const passedRules = Math.max(0, totalScopedRules - failedRuleIds.size);
  const scorePct = totalScopedRules === 0 ? 100 : Math.round((passedRules / totalScopedRules) * 100);

  return {
    profiles,
    scannedPath,
    fileCount,
    findings,
    totalScopedRules,
    passedRules,
    skippedRuntimeRules,
    scorePct,
    passed: findings.length === 0 && scorePct === 100,
  };
}

function writeFixtureFile(root, relPath, content) {
  const fullPath = path.join(root, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
}

async function runSelfTest() {
  const checklist = loadChecklist();
  assert.equal(checklist.rules.length, 36, `Expected 36 universal rules, found ${checklist.rules.length}`);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "powerwash-selftest-"));
  let server;
  try {
    // 1. Clean web fixture (includes CSS env(safe-area-inset-*) to preserve v2.0.0 non-false-positive)
    const webPassDir = path.join(tmpRoot, "web-pass");
    writeFixtureFile(
      webPassDir,
      "index.html",
      `<!doctype html>
<html>
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <link rel="canonical" href="https://example.com/" />
    <style>body { padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom, 0px); }</style>
  </head>
  <body>
    <header><img src="/assets/logo.png" alt="Logo" /></header>
    <main>
      <section data-featured-date="2026-12-21">Latest Dec 21, 2026</section>
      <ul>
        <li data-feed-date="2026-12-21">Ep 2</li>
        <li data-feed-date="2026-11-28">Ep 1</li>
      </ul>
      <a href="https://example.com/?strain=demo#strain-demo" target="_blank" rel="noopener noreferrer">Open</a>
    </main>
  </body>
</html>`
    );
    writeFixtureFile(webPassDir, "assets/logo.png", Buffer.alloc(1024, 1));
    writeFixtureFile(webPassDir, "_headers", `/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n`);

    const webPass = scanDist(webPassDir, checklist, { profile: "web" });
    assert.equal(webPass.passed, true, `Expected clean web to PASS, got: ${JSON.stringify(webPass.findings)}`);
    assert.equal(webPass.scorePct, 100);

    // 2. Regression: bare "safe-area" text still caught by PW-COPY-01
    const safeAreaDir = path.join(tmpRoot, "safe-area");
    writeFixtureFile(safeAreaDir, "index.html", `<p>Uses safe-area text.</p>`);
    const safeAreaRes = scanDist(safeAreaDir, checklist, { profile: "web" });
    assert.equal(safeAreaRes.findings.some((f) => f.ruleId === "PW-COPY-01"), true);

    // 3. CSS placeholder box workaround (4x fails PW-FILLER-01, 3x passes)
    const phPass = path.join(tmpRoot, "ph-pass");
    writeFixtureFile(
      phPass,
      "index.html",
      `<div class="ledger-thumb-placeholder"></div><div class="ledger-thumb-placeholder"></div><div class="ledger-thumb-placeholder"></div>`
    );
    assert.equal(scanDist(phPass, checklist, { profile: "web" }).passed, true);

    const phFail = path.join(tmpRoot, "ph-fail");
    writeFixtureFile(
      phFail,
      "index.html",
      `<div class="ledger-thumb-placeholder">REPLAY</div><div class="ledger-thumb-placeholder">REPLAY</div><div class="ledger-thumb-placeholder">REPLAY</div><div class="ledger-thumb-placeholder">REPLAY</div>`
    );
    const phFailRes = scanDist(phFail, checklist, { profile: "web" });
    assert.equal(phFailRes.passed, false);
    assert.equal(phFailRes.findings.some((f) => f.ruleId === "PW-FILLER-01" && f.message.includes("ledger-thumb-placeholder")), true);

    // 4. Stale featured date vs sibling feed max date (PW-DATE-01)
    const dateFail = path.join(tmpRoot, "date-fail");
    writeFixtureFile(
      dateFail,
      "index.html",
      `<section class="selected-replay">Featured NOV 28, 2026</section><div data-feed-date="2026-12-21">Newest</div>`
    );
    const dateFailRes = scanDist(dateFail, checklist, { profile: "web" });
    assert.equal(dateFailRes.findings.some((f) => f.ruleId === "PW-DATE-01"), true);

    // 5. Decorative labels + duplicate header logo + stacked identical-href CTAs
    const layoutFail = path.join(tmpRoot, "layout-fail");
    writeFixtureFile(
      layoutFail,
      "index.html",
      `<header><img src="/logo.png" alt="Logo" /></header><main><p>FILE 001 BLOCK 01</p><img src="/logo.png" alt="Dup" /><a href="https://example.com/x">One</a><a href="https://example.com/x">Two</a></main>`
    );
    const layoutFailRes = scanDist(layoutFail, checklist, { profile: "web" });
    assert.equal(layoutFailRes.findings.some((f) => f.ruleId === "PW-COPY-02"), true);
    assert.equal(layoutFailRes.findings.some((f) => f.ruleId === "PW-LAYOUT-01"), true);

    // 6. Archive profile check (PW-COMP-02) & comma-separated --profile web,archive
    const archiveFail = path.join(tmpRoot, "archive-fail");
    writeFixtureFile(archiveFail, "index.html", `<p>(DRAFT) example@test.com</p>`);
    const archiveRes = scanDist(archiveFail, checklist, { profile: "web,archive" });
    assert.equal(archiveRes.findings.some((f) => f.ruleId === "PW-COMP-02"), true);

    // 7. Swiss profile check (PW-SWISS-01) does NOT fail web profile
    const swissFail = path.join(tmpRoot, "swiss-fail");
    writeFixtureFile(swissFail, "style.css", `.card { border-radius: 8px; box-shadow: 0 2px 4px #000; background: linear-gradient(#000, #111); }`);
    assert.equal(scanDist(swissFail, checklist, { profile: "web" }).passed, true);
    const swissRes = scanDist(swissFail, checklist, { profile: "swiss" });
    assert.equal(swissRes.findings.some((f) => f.ruleId === "PW-SWISS-01"), true);

    // 8. Email profile checks (PW-EMAIL-01, PW-COMP-03)
    const emailPass = path.join(tmpRoot, "email-pass");
    writeFixtureFile(
      emailPass,
      "mail.html",
      `<body style="max-width:600px;"><a href="https://example.com/?strain=a#strain-a" target="_blank" rel="noopener noreferrer" style="display:block;min-height:44px;">View</a><a href="https://example.com/unsubscribe" style="display:inline-block;min-height:44px;">Unsubscribe</a></body>`
    );
    const emailPassRes = scanDist(emailPass, checklist, { profile: "email" });
    assert.equal(emailPassRes.passed, true, `Expected clean email to PASS: ${JSON.stringify(emailPassRes.findings)}`);
    assert.equal(emailPassRes.scorePct, 100);

    const emailFail = path.join(tmpRoot, "email-fail");
    writeFixtureFile(
      emailFail,
      "mail.html",
      `<head><link rel="stylesheet" href="https://example.com/a.css" /></head><body style="max-width:720px;"><p>*Treat* NEW · INDICA-DOM</p><a href="https://example.com/#strain-a" target="_blank" style="display:inline-block;height:30px;">View</a></body>`
    );
    const emailFailRes = scanDist(emailFail, checklist, { profile: "email" });
    assert.equal(emailFailRes.passed, false);
    assert.equal(emailFailRes.findings.some((f) => f.ruleId === "PW-EMAIL-01"), true);
    assert.equal(emailFailRes.findings.some((f) => f.ruleId === "PW-COMP-03"), true);
    assert.equal(emailFailRes.findings.some((f) => f.ruleId === "PW-COPY-01"), true);

    // 9. URL check self-test
    server = http.createServer((req, res) => {
      if (req.url === "/ok") {
        res.writeHead(200, { "Cache-Control": "public, max-age=60" });
        res.end("ok");
      } else if (req.url === "/feed") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("[]");
      } else {
        res.writeHead(500);
        res.end("err");
      }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const okF = [];
    await runUrlChecks(`http://127.0.0.1:${port}/ok`, `http://127.0.0.1:${port}/feed`, okF);
    assert.equal(okF.length, 0);
    const badF = [];
    await runUrlChecks(`http://127.0.0.1:${port}/bad`, `http://127.0.0.1:${port}/bad`, badF);
    assert.equal(badF.length >= 2, true);

    // 10. Blind-spot checks wired directly into scanDist (PW-COPY-04, PW-COPY-05, PW-MEDIA-06, PW-HEADER-01)
    const allStaticCount = getAllRules(checklist).filter((r) => r.mode === "static").length;
    assert.equal(allStaticCount, 25, `Expected 25 total static rules (21 core + 4 blind-spot), found ${allStaticCount}`);
    const blindFail = path.join(tmpRoot, "blind-fail");
    writeFixtureFile(
      blindFail,
      "index.html",
      `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" /><link rel="canonical" href="https://example.com/" /><style>header { position: sticky; top: 0; background: rgba(255,255,255,0.4); }</style></head><body><header><span>/GL-10 · /ar-sa</span></header><main><p>Hero espresso_shot.webp Next - > View</p><img src="/plates/dup.jpg" alt="1" /><img src="/plates/dup.jpg" alt="2" /></main></body></html>`
    );
    const blindFailRes = scanDist(blindFail, checklist, { profile: "web" });
    assert.equal(blindFailRes.passed, false);
    assert.equal(blindFailRes.findings.some((f) => f.ruleId === "PW-COPY-04"), true);
    assert.equal(blindFailRes.findings.some((f) => f.ruleId === "PW-COPY-05"), true);
    assert.equal(blindFailRes.findings.some((f) => f.ruleId === "PW-MEDIA-06"), true);
    assert.equal(blindFailRes.findings.some((f) => f.ruleId === "PW-HEADER-01"), true);
    assert.equal(blindFailRes.skippedRuntimeRules.length > 0, true);

    // 11. Regression: Tailwind v4 escaped env(safe-area-inset-*) selector + RULE-008 4K/24.5MB ceilings (PW-COPY-01, PW-PERF-03)
    const twPerfDir = path.join(tmpRoot, "tw-perf-pass");
    writeFixtureFile(
      twPerfDir,
      "index.html",
      `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" /><link rel="canonical" href="https://example.com/" /></head><body><main><img src="/media/hero-4k.webp" alt="Hero" /></main></body></html>`
    );
    writeFixtureFile(
      twPerfDir,
      "assets/index.css",
      `.bottom-\\[calc\\(84px\\+env\\(safe-area-inset-bottom\\)\\)\\]{bottom:calc(84px + env(safe-area-inset-bottom))}`
    );
    writeFixtureFile(twPerfDir, "media/hero-4k.webp", Buffer.alloc(0));
    fs.truncateSync(path.join(twPerfDir, "media/hero-4k.webp"), 3100000);
    writeFixtureFile(twPerfDir, "media/thumbs/hero-card.webp", Buffer.alloc(0));
    fs.truncateSync(path.join(twPerfDir, "media/thumbs/hero-card.webp"), 120000);
    writeFixtureFile(twPerfDir, "media/loop.mp4", Buffer.alloc(0));
    fs.truncateSync(path.join(twPerfDir, "media/loop.mp4"), 21000000);
    const twPerfPass = scanDist(twPerfDir, checklist, { profile: "web" });
    assert.equal(twPerfPass.passed, true, `Expected Tailwind safe-area + RULE-008 4K/21MB media to PASS, got: ${JSON.stringify(twPerfPass.findings)}`);

    const thumbFailDir = path.join(tmpRoot, "thumb-video-fail");
    writeFixtureFile(thumbFailDir, "media/thumbs/big-card.webp", Buffer.alloc(0));
    fs.truncateSync(path.join(thumbFailDir, "media/thumbs/big-card.webp"), 300000);
    writeFixtureFile(thumbFailDir, "media/oversized.mp4", Buffer.alloc(0));
    fs.truncateSync(path.join(thumbFailDir, "media/oversized.mp4"), 26000000);
    const thumbFailRes = scanDist(thumbFailDir, checklist, { profile: "web" });
    assert.equal(thumbFailRes.passed, false);
    assert.equal(thumbFailRes.findings.filter((f) => f.ruleId === "PW-PERF-03").length, 2);

    console.log(
      `PASS powerwash v${checklist.version} --self-test: 36 core + 4 blind-spot rules loaded (${allStaticCount} static, ${checklist.rules.filter((r) => r.mode === "runtime").length} runtime SKIPPED without Playwright); web clean=${webPass.scorePct}% (${webPass.passedRules}/${webPass.totalScopedRules}, env(safe-area-inset-*) ignored); blind-spots (PW-COPY-04, PW-COPY-05, PW-MEDIA-06, PW-HEADER-01), placeholder loop (>3x), stale date (PW-DATE-01), layout/copy (PW-COPY-02, PW-LAYOUT-01), archive (PW-COMP-02), swiss (PW-SWISS-01), email (${emailPassRes.scorePct}% pass / ${emailFailRes.scorePct}% fail), and url checks all verified.`
    );
    process.exit(0);
  } finally {
    if (server) server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  let profile = "";
  let scope = "";
  let selfTest = false;
  let browser = false;
  let help = false;
  let url = "";
  let feedUrl = "";
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--self-test") selfTest = true;
    else if (arg === "--browser") browser = true;
    else if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--profile") profile = argv[++i] ?? "";
    else if (arg.startsWith("--profile=")) profile = arg.slice("--profile=".length);
    else if (arg === "--scope") scope = argv[++i] ?? "";
    else if (arg.startsWith("--scope=")) scope = arg.slice("--scope=".length);
    else if (arg === "--url") url = argv[++i] ?? "";
    else if (arg.startsWith("--url=")) url = arg.slice("--url=".length);
    else if (arg === "--feed-url") feedUrl = argv[++i] ?? "";
    else if (arg.startsWith("--feed-url=")) feedUrl = arg.slice("--feed-url=".length);
    else positional.push(arg);
  }

  return { profile: profile || scope || "web", selfTest, browser, help, url, feedUrl, targetPath: positional[0] ?? "./dist" };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.selfTest) {
    await runSelfTest();
    return;
  }
  if (args.help) {
    console.log(
      "Usage: powerwash [--profile web|email|archive|swiss,...] [--scope web|email] [--url <url>] [--feed-url <url>] [--browser] <dist-dir|html-file> | powerwash --self-test"
    );
    process.exit(0);
  }

  const checklist = loadChecklist();
  const allRules = getAllRules(checklist);
  let profiles;
  try {
    profiles = parseProfiles(args.profile);
  } catch (err) {
    console.error(`FAIL [PW-IO] ${err.message}`);
    process.exit(1);
  }

  const runtimeRules = allRules.filter((r) => r.mode === "runtime" && isRuleInProfiles(r, profiles));

  let result;
  try {
    const findings = [];
    let fileCount = 0;
    let scannedPath = args.targetPath;
    const activeRules = [...allRules.filter((r) => r.mode === "static" && isRuleInProfiles(r, profiles))];

    if (fs.existsSync(path.resolve(args.targetPath))) {
      const staticRes = scanDist(args.targetPath, checklist, { profiles });
      findings.push(...staticRes.findings);
      fileCount = staticRes.fileCount;
      scannedPath = staticRes.scannedPath;
    } else if (!args.url) {
      throw new Error(`Target path not found: ${path.resolve(args.targetPath)}`);
    }

    if (args.url) {
      activeRules.push(...allRules.filter((r) => r.mode === "url" && isRuleInProfiles(r, profiles)));
      await runUrlChecks(args.url, args.feedUrl, findings);
    }

    if (args.browser) {
      console.log(
        `NOTE: Runtime checks (--browser) require Playwright/DevTools against a live URL; ${runtimeRules.length} runtime rule(s) active for profile=${profiles.join(",")}.`
      );
    }

    result = computeResult({
      profiles,
      scannedPath,
      fileCount,
      findings,
      activeRules,
      skippedRuntimeRules: runtimeRules,
    });
  } catch (err) {
    console.error(`FAIL [PW-IO] ${err.message}`);
    process.exit(1);
  }

  const runtimeStatusText = `${runtimeRules.length} runtime rule(s) SKIPPED (requires Playwright)`;

  if (!result.passed || result.scorePct < 100) {
    console.error(
      `POWERWASH STATIC SCORE: ${result.scorePct}% (${result.passedRules}/${result.totalScopedRules} static/url rules passed, ${result.findings.length} findings; ${runtimeStatusText}) — STATIC GATE: FAIL`
    );
    console.error(
      `POWERWASH FAIL [profile=${result.profiles.join(",")}] (${result.findings.length} finding(s) across ${result.fileCount} file(s) in ${result.scannedPath}):`
    );
    for (const f of result.findings) {
      console.error(`  FAIL [${f.ruleId}] ${f.file}: ${f.message}`);
    }
    if (runtimeRules.length > 0) {
      console.error(`RUNTIME RULES: ${runtimeStatusText} [${runtimeRules.map((r) => r.id).join(", ")}]`);
    }
    process.exit(1);
  }

  console.log(
    `POWERWASH STATIC SCORE: 100% (${result.passedRules}/${result.totalScopedRules} static/url rules passed, 0 findings; ${runtimeStatusText}) — STATIC GATE: PASS`
  );
  console.log(
    `POWERWASH PASS (profile=${result.profiles.join(",")}): ${result.passedRules}/${result.totalScopedRules} static/url rules passed across ${result.fileCount} file(s).`
  );
  if (runtimeRules.length > 0) {
    console.log(`RUNTIME RULES: ${runtimeStatusText} [${runtimeRules.map((r) => r.id).join(", ")}]`);
  }
  process.exit(0);
}

main();
