#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const CHECKLIST_PATH = path.join(ROOT_DIR, "rules", "checklist.json");

const VALID_SCOPES = new Set(["web", "email"]);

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
const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".avif",
  ".gif",
  ".svg",
  ".ico",
]);

function loadChecklist() {
  const raw = fs.readFileSync(CHECKLIST_PATH, "utf8");
  return JSON.parse(raw);
}

function isRuleInScope(rule, scope) {
  return !rule.scope || rule.scope === "both" || rule.scope === scope;
}

function walkFiles(targetPath, baseDir = targetPath, results = []) {
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    const name = path.basename(targetPath);
    return [{ fullPath: targetPath, relPath: name, name }];
  }

  const entries = fs.readdirSync(targetPath, { withFileTypes: true });
  for (const entry of entries) {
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
  return content.replace(/env\(\s*safe-area-inset-[a-z]+\s*(?:,[^)]+)?\)/gi, "");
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
    // Ignore CSS env(safe-area-inset-*) tokens required by iOS safe-area rules (RULE-019)
    const sanitizedForBannedScan = stripCssSafeAreaEnvTokens(content).toLowerCase();

    for (const term of banned) {
      if (sanitizedForBannedScan.includes(term.lower)) {
        findings.push({
          ruleId: "PW-COPY-01",
          file: file.relPath,
          message: `Found banned string "${term.original}"`,
        });
      }
    }

    if (!HTML_EXTENSIONS.has(ext)) continue;

    const text = extractRenderedHtmlText(content);

    const boldMatch = text.match(boldMarkdownRegex);
    if (boldMatch) {
      findings.push({
        ruleId: "PW-COPY-01",
        file: file.relPath,
        message: `Leaked bold Markdown artifact in rendered HTML text: "${boldMatch[0]}"`,
      });
    }

    const italicMatch = text.match(italicMarkdownRegex) || text.match(singleCharStarRegex);
    if (italicMatch) {
      findings.push({
        ruleId: "PW-COPY-01",
        file: file.relPath,
        message: `Leaked italic Markdown artifact in rendered HTML text: "${italicMatch[0]}"`,
      });
    }

    const backtickMatch = text.match(backtickMarkdownRegex);
    if (backtickMatch) {
      findings.push({
        ruleId: "PW-COPY-01",
        file: file.relPath,
        message: `Leaked backtick Markdown artifact in rendered HTML text: "${backtickMatch[0]}"`,
      });
    }

    const newPrefixMatch = text.match(newPrefixRegex);
    if (newPrefixMatch) {
      findings.push({
        ruleId: "PW-COPY-01",
        file: file.relPath,
        message: `Redundant badge prefix found in rendered HTML text: "${newPrefixMatch[0]}"`,
      });
    }

    const domSuffixMatch = text.match(domSuffixRegex);
    if (domSuffixMatch) {
      findings.push({
        ruleId: "PW-COPY-01",
        file: file.relPath,
        message: `Verbose -DOM subtype suffix found in rendered HTML text: "${domSuffixMatch[0]}"`,
      });
    }
  }
}

function checkFiller01(files, checklist, findings) {
  const maxAllowed = checklist.thresholds.maxRepeatedImageOnPage;
  const imgTagRegex = /<img\b[^>]*>/gi;
  const srcAttrRegex = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
  const classAttrRegex = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
  const placeholderClassRegex = /placeholder/i;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    const counts = new Map();
    let match;
    while ((match = imgTagRegex.exec(content)) !== null) {
      const srcMatch = srcAttrRegex.exec(match[0]);
      const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? "").trim();
      if (!src) continue;
      counts.set(src, (counts.get(src) ?? 0) + 1);
    }
    for (const [src, count] of counts.entries()) {
      if (count > maxAllowed) {
        findings.push({
          ruleId: "PW-FILLER-01",
          file: file.relPath,
          message: `Image src "${src}" repeated ${count}x (max ${maxAllowed})`,
        });
      }
    }

    const placeholderCounts = new Map();
    let classMatch;
    while ((classMatch = classAttrRegex.exec(content)) !== null) {
      const rawClasses = (classMatch[1] ?? classMatch[2] ?? classMatch[3] ?? "").trim();
      if (!rawClasses) continue;
      const seenOnTag = new Set();
      for (const token of rawClasses.split(/\s+/)) {
        if (!placeholderClassRegex.test(token) || seenOnTag.has(token)) continue;
        seenOnTag.add(token);
        placeholderCounts.set(token, (placeholderCounts.get(token) ?? 0) + 1);
      }
    }
    for (const [cls, count] of placeholderCounts.entries()) {
      if (count > maxAllowed) {
        findings.push({
          ruleId: "PW-FILLER-01",
          file: file.relPath,
          message: `Repeated placeholder CSS class ".${cls}" occurred ${count}x (max ${maxAllowed})`,
        });
      }
    }
  }
}

function checkChrome02(files, findings) {
  const showingRegex = /\bSHOWING\s+(\d+)\s+OF\s+(\d+)\b/gi;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext) && ext !== ".js" && ext !== ".mjs" && ext !== ".txt") {
      continue;
    }
    const content = fs.readFileSync(file.fullPath, "utf8");
    let match;
    while ((match = showingRegex.exec(content)) !== null) {
      if (match[1] === match[2]) {
        findings.push({
          ruleId: "PW-CHROME-02",
          file: file.relPath,
          message: `Static counter "${match[0]}"`,
        });
      }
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
  const headerFiles = files.filter((f) => f.name === "_headers");
  for (const file of headerFiles) {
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

function checkEmailMobile03(files, checklist, findings) {
  const minPx = checklist.thresholds.minTouchTargetPx;
  const externalStylesheetRegex = /<link\b[^>]*rel\s*=\s*(?:"stylesheet"|'stylesheet'|stylesheet)[^>]*>/gi;
  const controlRegex = /<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  const styleAttrRegex = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
  const heightDeclRegex = /\b(?:min-height|height)\s*:\s*(\d+(?:\.\d+)?)px\b/i;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!HTML_EXTENSIONS.has(ext)) continue;
    const content = fs.readFileSync(file.fullPath, "utf8");

    let linkMatch;
    while ((linkMatch = externalStylesheetRegex.exec(content)) !== null) {
      findings.push({
        ruleId: "PW-MOBILE-03",
        file: file.relPath,
        message: `Email HTML must use inline CSS (found external stylesheet link): ${linkMatch[0].slice(0, 100)}`,
      });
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
      if (heightMatch) {
        const px = Number(heightMatch[1]);
        if (px < minPx) {
          const label = isUnsubscribe ? "unsubscribe link" : "CTA button";
          findings.push({
            ruleId: "PW-MOBILE-03",
            file: file.relPath,
            message: `Email ${label} explicit height (${px}px) is below ${minPx}px minimum tap target`,
          });
        }
      }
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
      if (!href) continue;

      const hashIdx = href.indexOf("#strain-");
      if (hashIdx === -1) continue;

      const beforeHash = href.slice(0, hashIdx);
      if (!beforeHash.includes("?strain=")) {
        findings.push({
          ruleId: "PW-LINK-01",
          file: file.relPath,
          message: `Bare strain fragment link "${href}" lacks ?strain=<slug> query persistence across gates/hydration`,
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
  const cacheControl = res.headers.get("cache-control");
  if (!cacheControl) {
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

export async function runBrowserChecks(targetUrl, checklist, scope, findings) {
  let playwright;
  try {
    playwright = await import("playwright");
  } catch {
    throw new Error(
      "Playwright is not installed in this environment. Install playwright (`npm i -D playwright`) to run --browser checks."
    );
  }

  const minPx = checklist.thresholds.minTouchTargetPx;
  const maxDelta = checklist.thresholds.maxSiblingCtaDeltaPx;
  const viewports = [
    { width: 390, height: 844 },
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
  ];

  const browser = await playwright.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const consoleErrors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    for (const vp of viewports) {
      if (scope === "email" && vp.width > 600) continue;
      await page.setViewportSize(vp);
      await page.goto(targetUrl, { waitUntil: "networkidle" });

      // PW-BROWSER-04: Zero horizontal overflow
      if (scope === "web") {
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        if (overflow.scrollWidth > overflow.innerWidth) {
          findings.push({
            ruleId: "PW-BROWSER-04",
            file: `${targetUrl} (${vp.width}x${vp.height})`,
            message: `Horizontal overflow: scrollWidth=${overflow.scrollWidth}px > innerWidth=${overflow.innerWidth}px`,
          });
        }
      }

      // PW-BROWSER-01: 390x844 filter pills on ONE horizontal row with white-space: nowrap
      if (scope === "web" && vp.width === 390) {
        const pillIssues = await page.evaluate(() => {
          const issues = [];
          const groups = document.querySelectorAll('[role="tablist"], [data-filter-pills], .filter-pills');
          for (const group of groups) {
            const items = [...group.querySelectorAll("a, button")].filter((el) => el.offsetParent !== null);
            if (items.length < 2) continue;
            const tops = items.map((el) => Math.round(el.getBoundingClientRect().top));
            const spread = Math.max(...tops) - Math.min(...tops);
            if (spread > 4) {
              issues.push(`Filter pills wrapped across rows (top spread ${spread}px)`);
            }
            for (const el of items) {
              const ws = getComputedStyle(el).whiteSpace;
              if (ws !== "nowrap") {
                issues.push(`Filter pill "${el.textContent?.trim()}" has white-space: ${ws} (expected nowrap)`);
              }
            }
          }
          return issues;
        });
        for (const msg of pillIssues) {
          findings.push({ ruleId: "PW-BROWSER-01", file: targetUrl, message: msg });
        }
      }

      // PW-BROWSER-02: 1280x800 header nav on ONE single line
      if (scope === "web" && vp.width === 1280) {
        const navIssues = await page.evaluate(() => {
          const issues = [];
          const navs = document.querySelectorAll("header nav");
          for (const nav of navs) {
            const links = [...nav.querySelectorAll("a, button")].filter((el) => el.offsetParent !== null);
            if (links.length < 2) continue;
            const tops = links.map((el) => Math.round(el.getBoundingClientRect().top));
            const spread = Math.max(...tops) - Math.min(...tops);
            if (spread > 4) {
              issues.push(`Header nav wrapped onto multiple lines (top spread ${spread}px)`);
            }
          }
          return issues;
        });
        for (const msg of navIssues) {
          findings.push({ ruleId: "PW-BROWSER-02", file: targetUrl, message: msg });
        }
      }

      // PW-BROWSER-03: All visible interactive controls >= 44x44px
      const smallControls = await page.evaluate((minSize) => {
        const bad = [];
        for (const el of document.querySelectorAll("a, button")) {
          if (el.offsetParent === null) continue;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (rect.height < minSize || rect.width < minSize) {
            bad.push(`"${el.textContent?.trim().slice(0, 30) || el.tagName}" is ${Math.round(rect.width)}x${Math.round(rect.height)}px`);
          }
        }
        return bad.slice(0, 10);
      }, minPx);
      for (const msg of smallControls) {
        findings.push({
          ruleId: "PW-BROWSER-03",
          file: `${targetUrl} (${vp.width}x${vp.height})`,
          message: `Interactive control below ${minPx}x${minPx}px: ${msg}`,
        });
      }

      // PW-BROWSER-05: Sibling card footer / CTA button alignment (<= 2px delta)
      const alignmentIssues = await page.evaluate((deltaLimit) => {
        const bad = [];
        const containers = document.querySelectorAll("[data-card-grid], .grid, main section");
        for (const container of containers) {
          const cards = [...container.querySelectorAll(":scope > article, :scope > div")].filter(
            (el) => el.offsetParent !== null && el.querySelector("a, button")
          );
          if (cards.length < 2) continue;
          const ctas = cards.map((card) => {
            const buttons = card.querySelectorAll("a, button");
            return buttons[buttons.length - 1];
          }).filter(Boolean);
          const bottoms = ctas.map((el) => el.getBoundingClientRect().bottom);
          const topRow = ctas.filter((el) => Math.abs(el.getBoundingClientRect().top - ctas[0].getBoundingClientRect().top) < 200);
          if (topRow.length < 2) continue;
          const rowBottoms = topRow.map((el) => el.getBoundingClientRect().bottom);
          const delta = Math.max(...rowBottoms) - Math.min(...rowBottoms);
          if (delta > deltaLimit && bottoms.length >= 2) {
            bad.push(`Sibling card CTAs misaligned by ${delta.toFixed(1)}px (max ${deltaLimit}px)`);
          }
        }
        return bad.slice(0, 5);
      }, maxDelta);
      for (const msg of alignmentIssues) {
        findings.push({
          ruleId: "PW-BROWSER-05",
          file: `${targetUrl} (${vp.width}x${vp.height})`,
          message: msg,
        });
      }

      // PW-BROWSER-06: Zero broken images
      const brokenImgs = await page.evaluate(() =>
        [...document.querySelectorAll("img")]
          .filter((img) => img.complete && img.naturalWidth === 0)
          .map((img) => img.getAttribute("src") || "(no src)")
      );
      for (const src of brokenImgs) {
        findings.push({
          ruleId: "PW-BROWSER-06",
          file: `${targetUrl} (${vp.width}x${vp.height})`,
          message: `Broken image (naturalWidth === 0): ${src}`,
        });
      }
    }

    for (const errText of consoleErrors) {
      findings.push({
        ruleId: "PW-BROWSER-06",
        file: targetUrl,
        message: `Console error: ${errText}`,
      });
    }
  } finally {
    await browser.close();
  }
}

export function scanDist(targetPath, checklist = loadChecklist(), options = {}) {
  const scope = options.scope ?? checklist.defaultScope ?? "web";
  if (!VALID_SCOPES.has(scope)) {
    throw new Error(`Invalid scope "${scope}". Expected "web" or "email".`);
  }

  const resolvedPath = path.resolve(targetPath);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Target path not found: ${resolvedPath}`);
  }
  const stat = fs.statSync(resolvedPath);
  if (!stat.isDirectory() && !stat.isFile()) {
    throw new Error(`Target path is neither a directory nor a file: ${resolvedPath}`);
  }

  const files = walkFiles(resolvedPath);
  const findings = [];

  checkCopy01(files, checklist, findings);
  checkFiller01(files, checklist, findings);
  checkChrome02(files, findings);
  if (scope === "web") {
    checkPerf01(files, checklist, findings);
    checkPerf02(files, findings);
  }
  checkSeo01(files, findings);
  if (scope === "email") {
    checkEmailMobile03(files, checklist, findings);
  }
  checkLink01(files, findings);

  const activeStaticRules = checklist.staticRules.filter((r) => isRuleInScope(r, scope));
  return computeResult({
    scope,
    scannedPath: resolvedPath,
    fileCount: files.length,
    findings,
    activeRules: activeStaticRules,
  });
}

function computeResult({ scope, scannedPath, fileCount, findings, activeRules }) {
  const totalScopedRules = activeRules.length;
  const failedRuleIds = new Set(
    findings.map((f) => f.ruleId).filter((id) => activeRules.some((r) => r.id === id))
  );
  const passedRules = Math.max(0, totalScopedRules - failedRuleIds.size);
  const scorePct = totalScopedRules === 0 ? 100 : Math.round((passedRules / totalScopedRules) * 100);

  return {
    scope,
    scannedPath,
    fileCount,
    findings,
    totalScopedRules,
    passedRules,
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
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "powerwash-selftest-"));
  let server;
  try {
    // 1. Clean web fixture (includes CSS env(safe-area-inset-*) to verify PW-COPY-01 false-positive fix)
    const webPassDir = path.join(tmpRoot, "web-pass");
    writeFixtureFile(
      webPassDir,
      "index.html",
      `<!doctype html>
<html>
  <head>
    <title>Clean Site</title>
    <style>
      body { padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom, 0px); }
    </style>
  </head>
  <body>
    <img src="/assets/photo-a.webp" alt="A" />
    <img src="/assets/photo-a.webp" alt="A2" />
    <img src="/assets/photo-a.webp" alt="A3" />
    <a href="https://example.com/?strain=otb-gumbo#strain-otb-gumbo" target="_blank" rel="noopener noreferrer">External</a>
    <p>Clean copy.</p>
  </body>
</html>`
    );
    writeFixtureFile(webPassDir, "assets/logo.png", Buffer.alloc(1024, 1));
    writeFixtureFile(webPassDir, "assets/grain.png", Buffer.alloc(1024, 1));
    writeFixtureFile(
      webPassDir,
      "_headers",
      `/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n\n/*\n  X-Frame-Options: DENY\n`
    );

    const webPassResult = scanDist(webPassDir, checklist, { scope: "web" });
    assert.equal(
      webPassResult.passed,
      true,
      `Expected clean web fixture (with env(safe-area-inset-*)) to PASS, got: ${JSON.stringify(webPassResult.findings)}`
    );
    assert.equal(webPassResult.scorePct, 100);

    // 2. Regression: bare "safe-area" text MUST still trigger PW-COPY-01
    const safeAreaFailDir = path.join(tmpRoot, "safe-area-fail");
    writeFixtureFile(safeAreaFailDir, "index.html", `<p>Uses safe-area padding notes.</p>`);
    const safeAreaFailResult = scanDist(safeAreaFailDir, checklist, { scope: "web" });
    assert.equal(safeAreaFailResult.passed, false, 'Expected bare "safe-area" text to FAIL PW-COPY-01');
    assert.equal(
      safeAreaFailResult.findings.some((f) => f.ruleId === "PW-COPY-01" && f.message.includes("safe-area")),
      true,
      'Expected PW-COPY-01 finding for bare "safe-area"'
    );

    // 3. Dirty web fixture covering all web static rules
    const webFailDir = path.join(tmpRoot, "web-fail");
    writeFixtureFile(
      webFailDir,
      "index.html",
      `<!doctype html>
<html>
  <body>
    <p>Welcome to the hairline ledger and calendly.com</p>
    <p>NEW · INDICA-DOM *Treat* \`code\`</p>
    <p>SHOWING 6 OF 6</p>
    <img src="/img/dup.png" alt="1" />
    <img src="/img/dup.png" alt="2" />
    <img src="/img/dup.png" alt="3" />
    <img src="/img/dup.png" alt="4" />
    <a href="https://example.com" target="_blank">Unsafe</a>
    <a href="https://example.com/#strain-otb-gumbo">Bare hash</a>
  </body>
</html>`
    );
    writeFixtureFile(webFailDir, "assets/app.js.map", "{}");
    writeFixtureFile(webFailDir, "assets/logo-big.png", Buffer.alloc(29000, 1));
    writeFixtureFile(webFailDir, "assets/grain-big.png", Buffer.alloc(6000, 1));
    writeFixtureFile(webFailDir, "_headers", `/*\n  Cache-Control: public, max-age=3600\n`);

    const webFailResult = scanDist(webFailDir, checklist, { scope: "web" });
    assert.equal(webFailResult.passed, false, "Expected dirty web fixture to FAIL");
    assert.equal(webFailResult.scorePct < 100, true);
    const webHitRules = new Set(webFailResult.findings.map((f) => f.ruleId));
    const activeWebRules = checklist.staticRules.filter((r) => isRuleInScope(r, "web"));
    for (const rule of activeWebRules) {
      assert.equal(
        webHitRules.has(rule.id),
        true,
        `Web self-test expected rule ${rule.id} to trigger, hit rules: ${[...webHitRules].join(", ")}`
      );
    }

    // 4. Clean email fixture (proves web-only PW-PERF-02 is omitted in email scope)
    const emailPassDir = path.join(tmpRoot, "email-pass");
    writeFixtureFile(
      emailPassDir,
      "drop-alert.html",
      `<!doctype html>
<html>
  <body style="margin:0;background:#111111;color:#f5f5f0;">
    <img src="https://onlythebestclub.com/otb-logo.webp" alt="OTB" width="56" />
    <h1>New Arrivals</h1>
    <p><span>INDICA</span> · OTB Gumbo</p>
    <a href="https://onlythebestclub.com/?strain=otb-gumbo#strain-otb-gumbo" target="_blank" rel="noopener noreferrer" style="display:block;min-height:44px;line-height:44px;text-align:center;">View →</a>
    <a href="https://onlythebestclub.com/unsubscribe" target="_blank" rel="noopener noreferrer" style="display:inline-block;min-height:44px;line-height:44px;">Unsubscribe</a>
  </body>
</html>`
    );
    writeFixtureFile(emailPassDir, "_headers", `/*\n  Cache-Control: public, max-age=3600\n`);

    const emailPassResult = scanDist(emailPassDir, checklist, { scope: "email" });
    assert.equal(emailPassResult.passed, true);
    assert.equal(emailPassResult.scorePct, 100);

    // 5. Dirty email fixture (OTBC AAR regression cases)
    const emailFailDir = path.join(tmpRoot, "email-fail");
    writeFixtureFile(
      emailFailDir,
      "drop-alert-bad.html",
      `<!doctype html>
<html>
  <head><link rel="stylesheet" href="https://example.com/email.css" /></head>
  <body>
    <p><span>NEW · </span><span>INDICA-DOM</span> <span>*Treat*</span></p>
    <a href="https://onlythebestclub.com/#strain-otb-gumbo" target="_blank" style="display:inline-block;height:32px;line-height:32px;">View →</a>
    <a href="https://onlythebestclub.com/unsubscribe" style="display:inline-block;min-height:24px;">Unsubscribe</a>
  </body>
</html>`
    );

    const emailFailResult = scanDist(emailFailDir, checklist, { scope: "email" });
    assert.equal(emailFailResult.passed, false);
    assert.equal(emailFailResult.scorePct < 100, true);
    const emailHitRules = new Set(emailFailResult.findings.map((f) => f.ruleId));
    for (const requiredId of ["PW-COPY-01", "PW-SEO-01", "PW-MOBILE-03", "PW-LINK-01"]) {
      assert.equal(emailHitRules.has(requiredId), true);
    }

    // 6. --url check self-test using local HTTP server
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
    const okFindings = [];
    await runUrlChecks(`http://127.0.0.1:${port}/ok`, `http://127.0.0.1:${port}/feed`, okFindings);
    assert.equal(okFindings.length, 0, `Expected PW-URL-01 pass, got ${JSON.stringify(okFindings)}`);
    const badFindings = [];
    await runUrlChecks(`http://127.0.0.1:${port}/bad`, `http://127.0.0.1:${port}/bad`, badFindings);
    assert.equal(badFindings.length >= 2, true, "Expected PW-URL-01 fail on HTTP 500 + missing Cache-Control");

    // 7. v2.1.0 regression: repeated CSS placeholder blocks (>3x) and new banned strings
    const placeholderPassDir = path.join(tmpRoot, "placeholder-pass");
    writeFixtureFile(
      placeholderPassDir,
      "index.html",
      `<div class="ledger-thumb-placeholder"></div><div class="ledger-thumb-placeholder"></div><div class="ledger-thumb-placeholder"></div>`
    );
    const placeholderPassResult = scanDist(placeholderPassDir, checklist, { scope: "web" });
    assert.equal(placeholderPassResult.passed, true, "Expected 3x placeholder class to PASS PW-FILLER-01");

    const placeholderFailDir = path.join(tmpRoot, "placeholder-fail");
    writeFixtureFile(
      placeholderFailDir,
      "index.html",
      `<div class="ledger-thumb-placeholder">REPLAY</div><div class="ledger-thumb-placeholder">REPLAY</div><div class="ledger-thumb-placeholder">REPLAY</div><div class="ledger-thumb-placeholder">REPLAY</div>`
    );
    const placeholderFailResult = scanDist(placeholderFailDir, checklist, { scope: "web" });
    assert.equal(placeholderFailResult.passed, false, "Expected 4x .ledger-thumb-placeholder to FAIL PW-FILLER-01");
    assert.equal(
      placeholderFailResult.findings.some((f) => f.ruleId === "PW-FILLER-01" && f.message.includes("ledger-thumb-placeholder")),
      true,
      "Expected PW-FILLER-01 finding for .ledger-thumb-placeholder"
    );

    const newBannedTerms = ["broadcast desk", "FILE 001", "BLOCK 01", "BLOCK 02", "BLOCK 03"];
    const bannedCopyDir = path.join(tmpRoot, "banned-copy-v210");
    writeFixtureFile(bannedCopyDir, "index.html", `<p>${newBannedTerms.join(" | ")}</p>`);
    const bannedCopyResult = scanDist(bannedCopyDir, checklist, { scope: "web" });
    assert.equal(bannedCopyResult.passed, false, "Expected v2.1.0 banned strings to FAIL PW-COPY-01");
    for (const term of newBannedTerms) {
      assert.equal(
        bannedCopyResult.findings.some((f) => f.ruleId === "PW-COPY-01" && f.message.includes(term)),
        true,
        `Expected PW-COPY-01 to catch "${term}"`
      );
    }

    console.log(
      `PASS powerwash v${checklist.version} --self-test: web clean=${webPassResult.scorePct}% (${webPassResult.passedRules}/${webPassResult.totalScopedRules}, env(safe-area-inset-*) ignored), bare safe-area caught, web dirty=${webFailResult.scorePct}% (${webFailResult.passedRules}/${webFailResult.totalScopedRules}, ${webFailResult.findings.length} findings); email clean=${emailPassResult.scorePct}% (${emailPassResult.passedRules}/${emailPassResult.totalScopedRules}), email dirty=${emailFailResult.scorePct}% (${emailFailResult.passedRules}/${emailFailResult.totalScopedRules}, ${emailFailResult.findings.length} findings); url checks verified; placeholder loop (>3x) & v2.1.0 banned strings verified.`
    );
    process.exit(0);
  } finally {
    if (server) server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  let scope = "web";
  let selfTest = false;
  let browser = false;
  let help = false;
  let url = "";
  let feedUrl = "";
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--self-test") {
      selfTest = true;
    } else if (arg === "--browser") {
      browser = true;
    } else if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--scope") {
      scope = argv[++i] ?? "";
    } else if (arg.startsWith("--scope=")) {
      scope = arg.slice("--scope=".length);
    } else if (arg === "--url") {
      url = argv[++i] ?? "";
    } else if (arg.startsWith("--url=")) {
      url = arg.slice("--url=".length);
    } else if (arg === "--feed-url") {
      feedUrl = argv[++i] ?? "";
    } else if (arg.startsWith("--feed-url=")) {
      feedUrl = arg.slice("--feed-url=".length);
    } else {
      positional.push(arg);
    }
  }

  return { scope, selfTest, browser, help, url, feedUrl, targetPath: positional[0] ?? "./dist" };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.selfTest) {
    await runSelfTest();
    return;
  }

  if (args.help) {
    console.log(
      "Usage: powerwash [--scope web|email] [--browser] [--url <url>] [--feed-url <url>] <dist-dir|html-file> | powerwash --self-test"
    );
    process.exit(0);
  }

  const checklist = loadChecklist();
  if (!VALID_SCOPES.has(args.scope)) {
    console.error(`FAIL [PW-IO] Invalid scope "${args.scope}". Expected "web" or "email".`);
    process.exit(1);
  }

  let result;
  try {
    const findings = [];
    let fileCount = 0;
    let scannedPath = args.targetPath;
    const activeRules = [...checklist.staticRules.filter((r) => isRuleInScope(r, args.scope))];

    if (fs.existsSync(path.resolve(args.targetPath))) {
      const staticResult = scanDist(args.targetPath, checklist, { scope: args.scope });
      findings.push(...staticResult.findings);
      fileCount = staticResult.fileCount;
      scannedPath = staticResult.scannedPath;
    } else if (!args.url) {
      throw new Error(`Target path not found: ${path.resolve(args.targetPath)}`);
    }

    if (args.url) {
      activeRules.push(...checklist.urlRules.filter((r) => isRuleInScope(r, args.scope)));
      await runUrlChecks(args.url, args.feedUrl, findings);
    }

    if (args.browser) {
      if (!args.url) {
        throw new Error("--browser requires --url <http://localhost:PORT or https://...>.");
      }
      activeRules.push(...checklist.browserRules.filter((r) => isRuleInScope(r, args.scope)));
      await runBrowserChecks(args.url, checklist, args.scope, findings);
    }

    result = computeResult({
      scope: args.scope,
      scannedPath,
      fileCount,
      findings,
      activeRules,
    });
  } catch (err) {
    console.error(`FAIL [PW-IO] ${err.message}`);
    process.exit(1);
  }

  if (!result.passed || result.scorePct < 100) {
    console.error(
      `POWERWASH SCORE: ${result.scorePct}% (${result.passedRules}/${result.totalScopedRules} rules passed, ${result.findings.length} findings) — GATE: FAIL`
    );
    console.error(
      `POWERWASH FAIL [scope=${result.scope}] (${result.findings.length} finding(s) across ${result.fileCount} file(s) in ${result.scannedPath}):`
    );
    for (const f of result.findings) {
      console.error(`  FAIL [${f.ruleId}] ${f.file}: ${f.message}`);
    }
    process.exit(1);
  }

  console.log(
    `POWERWASH SCORE: 100% (${result.passedRules}/${result.totalScopedRules} rules passed, 0 findings) — GATE: PASS`
  );
  console.log(
    `POWERWASH PASS (scope=${result.scope}): ${result.passedRules}/${result.totalScopedRules} measurable rules passed across ${result.fileCount} file(s) in ${result.scannedPath}.`
  );
  process.exit(0);
}

main();
