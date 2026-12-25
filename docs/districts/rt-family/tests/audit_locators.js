/* Exhaustive printed-page audit for every RT model/table locator.
   A global source match is not enough: each normalized snippet must occur on
   the printed page claimed by its locator in the June 2026 text lock. */
const fs = require("node:fs");
const path = require("node:path");

const familyDir = path.resolve(__dirname, "..");
const cases = [
  ["model/district-rt-7.json", "reference/source-rt-7.txt"],
  ["model/district-rt-9.json", "reference/source-rt-9.txt"],
  ["reference/working-table-rt-7.json", "reference/source-rt-7.txt"],
  ["reference/working-table-rt-9.json", "reference/source-rt-9.txt"]
];
const expectedTotal = 228;
const normalize = value => value.normalize("NFKC").replace(/\s+/gu, " ").trim();
const pointerPart = value => String(value).replace(/~/g, "~0").replace(/\//g, "~1");

function collectLocators(value, parts = [], found = []) {
  if (!value || typeof value !== "object") return found;
  if (Number.isInteger(value.page) && typeof value.snippet === "string") {
    found.push({locator: value, pointer: `/${parts.map(pointerPart).join("/")}`});
  }
  for (const [key, child] of Object.entries(value)) {
    collectLocators(child, [...parts, key], found);
  }
  return found;
}

let total = 0;
let passed = 0;
const failures = [];

for (const [artifactRel, lockRel] of cases) {
  const artifact = JSON.parse(fs.readFileSync(path.join(familyDir, artifactRel), "utf8"));
  const rawPages = fs.readFileSync(path.join(familyDir, lockRel), "utf8").split("\f");
  if (rawPages.at(-1) === "") rawPages.pop();
  const pages = rawPages.map(normalize);
  const locators = collectLocators(artifact);
  let artifactPassed = 0;

  if (pages.length !== 15) {
    failures.push(`${lockRel}: expected 15 printed pages, found ${pages.length}`);
  }
  pages.forEach((page, index) => {
    if (!page.includes(`Page ${index + 1}`)) {
      failures.push(`${lockRel}: split page ${index + 1} lacks its printed Page ${index + 1} footer`);
    }
  });

  for (const {locator, pointer} of locators) {
    total += 1;
    const snippet = normalize(locator.snippet);
    const claimedPage = pages[locator.page - 1];
    if (claimedPage && snippet && claimedPage.includes(snippet)) {
      passed += 1;
      artifactPassed += 1;
      continue;
    }
    const candidatePages = [];
    pages.forEach((page, index) => {
      if (snippet && page.includes(snippet)) candidatePages.push(index + 1);
    });
    failures.push(
      `${artifactRel}${pointer}: claimed p.${locator.page}; normalized snippet found on ` +
      `${candidatePages.length ? candidatePages.map(page => `p.${page}`).join(", ") : "no page"}: ` +
      `${JSON.stringify(locator.snippet)}`
    );
  }
  console.log(`${artifactRel}: ${artifactPassed}/${locators.length} page-correct`);
}

if (total !== expectedTotal) {
  failures.push(`locator inventory: expected ${expectedTotal}, found ${total}`);
}
if (failures.length) {
  failures.forEach(failure => console.error(`FAIL: ${failure}`));
}
console.log(`RT locator audit: ${passed}/${total} page-correct`);
process.exit(failures.length ? 1 : 0);
