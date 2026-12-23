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

  const activeAutoRules = checklist.automatedRules.filter((r) => isRuleInScope(r, scope));
  const totalScopedRules = activeAutoRules.length;
  const failedRuleIds = new Set(
    findings.map((f) => f.ruleId).filter((id) => activeAutoRules.some((r) => r.id === id))
  );
  const passedRules = Math.max(0, totalScopedRules - failedRuleIds.size);
  const scorePct = totalScopedRules === 0 ? 100 : Math.round((passedRules / totalScopedRules) * 100);

  return {
    scope,
    scannedPath: resolvedPath,
    fileCount: files.length,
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

function runSelfTest() {
  const checklist = loadChecklist();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "powerwash-selftest-"));
  try {
    // 1. Clean web fixture
    const webPassDir = path.join(tmpRoot, "web-pass");
    writeFixtureFile(
      webPassDir,
      "index.html",
      `<!doctype html>
<html>
  <head><title>Clean Site</title></head>
  <body>
    <img src="/assets/photo-a.webp" alt="A" />
    <img src="/assets/photo-a.webp" alt="A2" />
    <img src="/assets/photo-a.webp" alt="A3" />
    <a href="https://example.com/?strain=otb-gumbo#strain-otb-gumbo" target="_blank" rel="noopener noreferrer">External</a>
    <p>Plain human copy with no banned terms.</p>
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
      `Expected clean web fixture to PASS, got: ${JSON.stringify(webPassResult.findings)}`
    );

    // 2. Dirty web fixture covering all web automated rules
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
    const webHitRules = new Set(webFailResult.findings.map((f) => f.ruleId));
    const activeWebRules = checklist.automatedRules.filter((r) => isRuleInScope(r, "web"));
    for (const rule of activeWebRules) {
      assert.equal(
        webHitRules.has(rule.id),
        true,
        `Web self-test expected rule ${rule.id} to trigger, hit rules: ${[...webHitRules].join(", ")}`
      );
    }

    // 3. Clean email fixture (includes a _headers wildcard to prove web-only PW-PERF-02 is omitted in email scope)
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
    assert.equal(
      emailPassResult.passed,
      true,
      `Expected clean email fixture to PASS, got: ${JSON.stringify(emailPassResult.findings)}`
    );

    // 4. Dirty email fixture (OTBC AAR regression cases)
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
    assert.equal(emailFailResult.passed, false, "Expected dirty email fixture to FAIL");
    const emailHitRules = new Set(emailFailResult.findings.map((f) => f.ruleId));
    for (const requiredId of ["PW-COPY-01", "PW-SEO-01", "PW-MOBILE-03", "PW-LINK-01"]) {
      assert.equal(
        emailHitRules.has(requiredId),
        true,
        `Email self-test expected rule ${requiredId} to trigger, hit rules: ${[...emailHitRules].join(", ")}`
      );
    }

    const emailCopyMsgs = emailFailResult.findings
      .filter((f) => f.ruleId === "PW-COPY-01")
      .map((f) => f.message)
      .join(" | ");
    assert.match(emailCopyMsgs, /Treat/, "Expected PW-COPY-01 to catch *Treat* Markdown leak");
    assert.match(emailCopyMsgs, /INDICA-DOM/, "Expected PW-COPY-01 to catch -DOM suffix");
    assert.match(emailCopyMsgs, /NEW/, "Expected PW-COPY-01 to catch NEW · prefix");

    assert.equal(webPassResult.scorePct, 100, `Expected clean web score 100%, got ${webPassResult.scorePct}%`);
    assert.equal(webFailResult.scorePct < 100, true, `Expected dirty web score < 100%, got ${webFailResult.scorePct}%`);
    assert.equal(emailPassResult.scorePct, 100, `Expected clean email score 100%, got ${emailPassResult.scorePct}%`);
    assert.equal(emailFailResult.scorePct < 100, true, `Expected dirty email score < 100%, got ${emailFailResult.scorePct}%`);

    console.log(
      `PASS powerwash v${checklist.version} --self-test: web clean=${webPassResult.scorePct}% (${webPassResult.passedRules}/${webPassResult.totalScopedRules}), web dirty=${webFailResult.scorePct}% (${webFailResult.passedRules}/${webFailResult.totalScopedRules}, ${webFailResult.findings.length} findings); email clean=${emailPassResult.scorePct}% (${emailPassResult.passedRules}/${emailPassResult.totalScopedRules}, web-only rules omitted), email dirty=${emailFailResult.scorePct}% (${emailFailResult.passedRules}/${emailFailResult.totalScopedRules}, ${emailFailResult.findings.length} findings).`
    );
    process.exit(0);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  let scope = "web";
  let selfTest = false;
  let help = false;
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--self-test") {
      selfTest = true;
    } else if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--scope") {
      scope = argv[++i] ?? "";
    } else if (arg.startsWith("--scope=")) {
      scope = arg.slice("--scope=".length);
    } else {
      positional.push(arg);
    }
  }

  return { scope, selfTest, help, targetPath: positional[0] ?? "./dist" };
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.selfTest) {
    runSelfTest();
    return;
  }

  if (args.help) {
    console.log("Usage: powerwash [--scope web|email] <dist-dir|html-file> | powerwash --self-test");
    process.exit(0);
  }

  const checklist = loadChecklist();

  let result;
  try {
    result = scanDist(args.targetPath, checklist, { scope: args.scope });
  } catch (err) {
    console.error(`FAIL [PW-IO] ${err.message}`);
    process.exit(1);
  }

  const activeManualRules = checklist.manualRules.filter((r) => isRuleInScope(r, result.scope));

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
    `POWERWASH PASS (automated, scope=${result.scope}): ${result.passedRules}/${result.totalScopedRules} rules passed across ${result.fileCount} file(s) in ${result.scannedPath}.`
  );
  console.log("\nREMAINING MANUAL CHECKLIST:");
  for (const rule of activeManualRules) {
    console.log(`  [ ] ${rule.id} [${rule.scope}]: ${rule.description}`);
  }
  process.exit(0);
}

main();
