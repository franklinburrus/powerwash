#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const CHECKLIST_PATH = path.join(ROOT_DIR, "rules", "checklist.json");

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

function walkFiles(dir, baseDir = dir, results = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, baseDir, results);
    } else if (entry.isFile()) {
      const relPath = path.relative(baseDir, fullPath).split(path.sep).join("/");
      results.push({ fullPath, relPath, name: entry.name });
    }
  }
  return results;
}

function checkCopy01(files, checklist, findings) {
  const banned = checklist.bannedStrings.map((s) => ({
    original: s,
    lower: s.toLowerCase(),
  }));

  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext) && file.name !== "_headers") continue;
    const content = fs.readFileSync(file.fullPath, "utf8");
    const lower = content.toLowerCase();
    for (const term of banned) {
      if (lower.includes(term.lower)) {
        findings.push({
          ruleId: "PW-COPY-01",
          file: file.relPath,
          message: `Found banned string "${term.original}"`,
        });
      }
    }
  }
}

function checkFiller01(files, checklist, findings) {
  const maxAllowed = checklist.thresholds.maxRepeatedImageOnPage;
  const imgTagRegex = /<img\b[^>]*>/gi;
  const srcAttrRegex = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;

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
      const left = match[1];
      const right = match[2];
      if (left === right) {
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

export function scanDist(distDir, checklist = loadChecklist()) {
  const resolvedDir = path.resolve(distDir);
  if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
    throw new Error(`Target directory not found or not a directory: ${resolvedDir}`);
  }

  const files = walkFiles(resolvedDir);
  const findings = [];

  checkCopy01(files, checklist, findings);
  checkFiller01(files, checklist, findings);
  checkChrome02(files, findings);
  checkPerf01(files, checklist, findings);
  checkPerf02(files, findings);
  checkSeo01(files, findings);

  return {
    scannedDir: resolvedDir,
    fileCount: files.length,
    findings,
    passed: findings.length === 0,
  };
}

function writeFixtureFile(root, relPath, content) {
  const fullPath = path.join(root, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
}

function runSelfTest() {
  const checklist = loadChecklist();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "powerwash-selftest-"));
  try {
    const passDir = path.join(tmpRoot, "pass");
    const failDir = path.join(tmpRoot, "fail");

    // Passing fixture
    writeFixtureFile(
      passDir,
      "index.html",
      `<!doctype html>
<html>
  <head><title>Clean Site</title></head>
  <body>
    <img src="/assets/photo-a.webp" alt="A" />
    <img src="/assets/photo-a.webp" alt="A2" />
    <img src="/assets/photo-a.webp" alt="A3" />
    <a href="https://example.com" target="_blank" rel="noopener noreferrer">External</a>
    <p>Plain human copy with no banned terms.</p>
  </body>
</html>`
    );
    writeFixtureFile(passDir, "assets/logo.png", Buffer.alloc(1024, 1));
    writeFixtureFile(passDir, "assets/grain.png", Buffer.alloc(1024, 1));
    writeFixtureFile(
      passDir,
      "_headers",
      `/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n\n/*\n  X-Frame-Options: DENY\n`
    );

    const passResult = scanDist(passDir, checklist);
    assert.equal(passResult.passed, true, `Expected clean fixture to PASS, got: ${JSON.stringify(passResult.findings)}`);

    // Failing fixture covering every automated rule
    writeFixtureFile(
      failDir,
      "index.html",
      `<!doctype html>
<html>
  <body>
    <p>Welcome to the hairline ledger and calendly.com</p>
    <p>SHOWING 6 OF 6</p>
    <img src="/img/dup.png" alt="1" />
    <img src="/img/dup.png" alt="2" />
    <img src="/img/dup.png" alt="3" />
    <img src="/img/dup.png" alt="4" />
    <a href="https://example.com" target="_blank">Unsafe</a>
  </body>
</html>`
    );
    writeFixtureFile(failDir, "assets/app.js.map", "{}");
    writeFixtureFile(failDir, "assets/logo-big.png", Buffer.alloc(29000, 1));
    writeFixtureFile(failDir, "assets/grain-big.png", Buffer.alloc(6000, 1));
    writeFixtureFile(failDir, "_headers", `/*\n  Cache-Control: public, max-age=3600\n`);

    const failResult = scanDist(failDir, checklist);
    assert.equal(failResult.passed, false, "Expected dirty fixture to FAIL");

    const hitRules = new Set(failResult.findings.map((f) => f.ruleId));
    for (const rule of checklist.automatedRules) {
      assert.equal(
        hitRules.has(rule.id),
        true,
        `Self-test expected rule ${rule.id} to trigger, hit rules: ${[...hitRules].join(", ")}`
      );
    }

    console.log(
      `PASS powerwash v${checklist.version} --self-test: clean fixture passed (0 findings), dirty fixture triggered all ${checklist.automatedRules.length} automated rules (${failResult.findings.length} findings).`
    );
    process.exit(0);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

function main() {
  const args = process.argv.slice(2);

  if (args.includes("--self-test")) {
    runSelfTest();
    return;
  }

  if (args.includes("--help") || args.includes("-h")) {
    console.log("Usage: powerwash <dist-dir> | powerwash --self-test");
    process.exit(0);
  }

  const targetDir = args[0] ?? "./dist";
  const checklist = loadChecklist();

  let result;
  try {
    result = scanDist(targetDir, checklist);
  } catch (err) {
    console.error(`FAIL [PW-IO] ${err.message}`);
    process.exit(1);
  }

  if (!result.passed) {
    console.error(
      `POWERWASH FAIL (${result.findings.length} finding(s) across ${result.fileCount} file(s) in ${result.scannedDir}):`
    );
    for (const f of result.findings) {
      console.error(`  FAIL [${f.ruleId}] ${f.file}: ${f.message}`);
    }
    process.exit(1);
  }

  console.log(
    `POWERWASH PASS (automated): ${checklist.automatedRules.length}/${checklist.automatedRules.length} rules passed across ${result.fileCount} file(s) in ${result.scannedDir}.`
  );
  console.log("\nREMAINING MANUAL CHECKLIST:");
  for (const rule of checklist.manualRules) {
    console.log(`  [ ] ${rule.id}: ${rule.description}`);
  }
  process.exit(0);
}

main();
