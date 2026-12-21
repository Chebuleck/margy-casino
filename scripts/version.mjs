// Sets ?v= on every cached asset to a hash of its contents, so a changed file
// always gets a new URL. `--check` fails instead of writing.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const check = process.argv.includes("--check");
const read = (file) => readFileSync("public/" + file, "utf8");
// Line endings are normalised so Windows checkouts produce the same hash.
const hash = (file) => createHash("sha256").update(read(file).replace(/\r\n/g, "\n")).digest("hex").slice(0, 8);

const stale = [];
// md.js goes first: index.html hashes it after its own import is updated.
for (const file of ["md.js", "index.html"]) {
  const before = read(file);
  const after = before.replace(
    /(["'])(\.?\/)([\w\/-]+\.(?:js|css))\?v=\w+\1/g,
    (_, quote, prefix, asset) => `${quote}${prefix}${asset}?v=${hash(asset)}${quote}`
  );
  if (after === before) continue;
  stale.push(file);
  if (!check) writeFileSync("public/" + file, after);
}
if (check && stale.length) {
  console.error(`Stale asset versions in ${stale.join(", ")}: run npm run version:assets`);
  process.exit(1);
}
