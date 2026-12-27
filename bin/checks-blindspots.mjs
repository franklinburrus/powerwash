#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HTML_EXTENSIONS = new Set([".html", ".htm"]);
const CSS_EXTENSIONS = new Set([".css"]);

function walkFiles(targetPath, baseDir = targetPath, results = []) {
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    return [{ fullPath: targetPath, relPath: path.basename(targetPath), name: path.basename(targetPath) }];
  }
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const fullPath = path.join(targetPath, entry.name);
    if (entry.isDirectory()) walkFiles(fullPath, baseDir, results);
    else if (entry.isFile()) {
      results.push({ fullPath, relPath: path.relative(baseDir, fullPath).split(path.sep).join("/"), name: entry.name });
    }
  }
  return results;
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

function isTransparentOrMissingBg(block) {
  const bgMatch = block.match(/\bbackground(?:-color)?\s*:\s*([^;]+)/i);
  if (!bgMatch) return true;
  const val = bgMatch[1].trim().toLowerCase();
  if (val === "transparent" || val === "none" || val === "initial" || val === "unset") return true;
  const rgbaMatch = val.match(/rgba\([^)]*,\s*([0-9.]+)\s*\)/);
  if (rgbaMatch && Number(rgbaMatch[1]) < 0.95) return true;
  const hslaMatch = val.match(/hsla\([^)]*,\s*([0-9.]+)\s*\)/);
  if (hslaMatch && Number(hslaMatch[1]) < 0.95) return true;
  const alphaSlash = val.match(/(?:rgb|hsl|oklch)\([^)]*\/\s*([0-9.]+)%?\s*\)/);
  if (alphaSlash) {
    const raw = Number(alphaSlash[1]);
    const normalized = val.includes("%") ? raw / 100 : raw;
    if (normalized < 0.95) return true;
  }
  return false;
}

export function scanBlindSpots(targetPath) {
  const resolved = path.resolve(targetPath);
  const files = walkFiles(resolved);
  const findings = [];

  const filenameLeakRegex = /\b[A-Za-z0-9_\-./]+\.(?:jpe?g|png|webp)\b/gi;
  const strayArrowRegex = /(?<!-)-\s+>(?!>)/g;
  const doubleLeadingSlashRegex = /(?:^|[\s(>])\/[A-Za-z0-9][A-Za-z0-9_-]*\s*[·|•]\s*\/[A-Za-z0-9][A-Za-z0-9_-]*/g;
  const imgTagRegex = /<img\b[^>]*>/gi;
  const srcAttrRegex = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
  const ignoreAssetRegex = /(?:logo|icon|favicon|avatar|badge|sprite|chevron|arrow)/i;
  const cssBlockRegex = /([^{}]+)\{([^{}]*)\}/g;
  const headerSelectorRegex = /(?:^|[\s,>+~])(?:header|nav|\.site-header|\.nav-bar|\.sticky-header|\.top-bar|\.topbar)\b/i;
  const stickyOrFixedRegex = /\bposition\s*:\s*(?:sticky|fixed)\b/i;
  const backdropFilterRegex = /\b(?:-webkit-)?backdrop-filter\s*:\s*(?!none\b)[^;]+/i;

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    let cssChunks = [];

    if (HTML_EXTENSIONS.has(ext)) {
      const content = fs.readFileSync(file.fullPath, "utf8");
      const text = extractRenderedHtmlText(content);

      const fnMatch = text.match(filenameLeakRegex);
      if (fnMatch) {
        findings.push({ ruleId: "PW-COPY-04", file: file.relPath, message: `Image filename leaked in UI text: "${fnMatch[0]}"` });
      }
      const arrowMatch = text.match(strayArrowRegex);
      if (arrowMatch) {
        findings.push({ ruleId: "PW-COPY-05", file: file.relPath, message: `Stray arrow typo ("- >") in UI text: "${arrowMatch[0]}"` });
      }
      const slashMatch = text.match(doubleLeadingSlashRegex);
      if (slashMatch) {
        findings.push({ ruleId: "PW-COPY-05", file: file.relPath, message: `Double-leading slash artifact in UI text: "${slashMatch[0].trim()}"` });
      }

      const imgCounts = new Map();
      let im;
      imgTagRegex.lastIndex = 0;
      while ((im = imgTagRegex.exec(content)) !== null) {
        const srcMatch = srcAttrRegex.exec(im[0]);
        const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? "").trim();
        if (!src || /^data:/i.test(src) || ignoreAssetRegex.test(src)) continue;
        imgCounts.set(src, (imgCounts.get(src) ?? 0) + 1);
      }
      for (const [src, count] of imgCounts.entries()) {
        if (count >= 2) {
          findings.push({ ruleId: "PW-MEDIA-06", file: file.relPath, message: `Duplicate plate image "${src}" rendered ${count}x (max 1x)` });
        }
      }

      const styleRegex = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
      let sm;
      while ((sm = styleRegex.exec(content)) !== null) cssChunks.push(sm[1]);

      const inlineHeaderRegex = /<(header|nav)\b[^>]*\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi;
      let ih;
      while ((ih = inlineHeaderRegex.exec(content)) !== null) {
        const styleText = ih[2] ?? ih[3] ?? "";
        if (stickyOrFixedRegex.test(styleText) && isTransparentOrMissingBg(styleText) && !backdropFilterRegex.test(styleText)) {
          findings.push({ ruleId: "PW-HEADER-01", file: file.relPath, message: `Inline sticky/fixed <${ih[1]}> lacks opaque background or backdrop-filter` });
        }
      }
    } else if (CSS_EXTENSIONS.has(ext)) {
      cssChunks.push(fs.readFileSync(file.fullPath, "utf8"));
    }

    for (const css of cssChunks) {
      cssBlockRegex.lastIndex = 0;
      let bm;
      while ((bm = cssBlockRegex.exec(css)) !== null) {
        const selector = bm[1].trim();
        const body = bm[2];
        if (!headerSelectorRegex.test(selector) || !stickyOrFixedRegex.test(body)) continue;
        if (isTransparentOrMissingBg(body) && !backdropFilterRegex.test(body)) {
          findings.push({ ruleId: "PW-HEADER-01", file: file.relPath, message: `Sticky/fixed header "${selector.slice(0, 60)}" lacks opaque background or backdrop-filter` });
        }
      }
    }
  }

  return { passed: findings.length === 0, findings, fileCount: files.length };
}

function runSelfTest() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pw-blindspots-"));
  try {
    const passDir = path.join(tmp, "pass");
    fs.mkdirSync(passDir, { recursive: true });
    fs.writeFileSync(
      path.join(passDir, "index.html"),
      `<!doctype html><html><head><style>header { position: sticky; top: 0; background: rgba(10,10,10,0.75); backdrop-filter: blur(12px); }</style></head><body><header><img src="/logo.png" alt="Logo" /></header><main><img src="/plates/a.webp" alt="A" /><img src="/plates/b.webp" alt="B" /><p>GL-10 · Clean copy</p></main></body></html>`
    );
    const passRes = scanBlindSpots(passDir);
    assert.equal(passRes.passed, true, `Expected PASS, got ${JSON.stringify(passRes.findings)}`);

    const failDir = path.join(tmp, "fail");
    fs.mkdirSync(failDir, { recursive: true });
    fs.writeFileSync(
      path.join(failDir, "index.html"),
      `<!doctype html><html><head><style>header { position: sticky; top: 0; background: rgba(255,255,255,0.4); }</style></head><body><header><span>/GL-10 · /ar-sa</span></header><main><p>Hero espresso_shot.webp Next - > View</p><img src="/plates/dup.jpg" alt="1" /><img src="/plates/dup.jpg" alt="2" /></main></body></html>`
    );
    const failRes = scanBlindSpots(failDir);
    assert.equal(failRes.passed, false);
    assert.equal(failRes.findings.some((f) => f.ruleId === "PW-COPY-04"), true);
    assert.equal(failRes.findings.some((f) => f.ruleId === "PW-COPY-05" && f.message.includes("- >")), true);
    assert.equal(failRes.findings.some((f) => f.ruleId === "PW-COPY-05" && f.message.includes("/GL-10")), true);
    assert.equal(failRes.findings.some((f) => f.ruleId === "PW-MEDIA-06"), true);
    assert.equal(failRes.findings.some((f) => f.ruleId === "PW-HEADER-01"), true);

    console.log("PASS powerwash blind-spots --self-test: 4/4 rules (PW-COPY-04, PW-COPY-05, PW-MEDIA-06, PW-HEADER-01) verified.");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const __filename = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const args = process.argv.slice(2);
  if (args.includes("--self-test")) {
    runSelfTest();
    process.exit(0);
  }
  const target = args[0] ?? "./dist";
  const res = scanBlindSpots(target);
  if (!res.passed) {
    console.error(`BLINDSPOT GATE: FAIL (${res.findings.length} finding(s))`);
    for (const f of res.findings) console.error(`  FAIL [${f.ruleId}] ${f.file}: ${f.message}`);
    process.exit(1);
  }
  console.log(`BLINDSPOT GATE: PASS (4/4 rules passed across ${res.fileCount} file(s))`);
}
