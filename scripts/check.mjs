import { readFileSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { strict as assert } from "node:assert";

const files = ["dev-server.mjs"];
for (const dir of ["src","local","public","public/js","test","scripts"]) {
  for (const name of readdirSync(dir)) {
    if (/\.m?js$/.test(name)) files.push(join(dir,name));
  }
}
for (const file of files) {
  const {status,error} = spawnSync(process.execPath, ["--check", file], {stdio:"inherit"});
  if (error) throw error;
  if (status !== 0) process.exit(1);
}
const html = readFileSync("public/index.html","utf8");
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(ids.length, new Set(ids).size, "Duplicate static id in index.html");
for (const [,file] of html.matchAll(/<(?:script|link) [^>]*(?:src|href)="\/([^"?]+)/g)) {
  assert.ok(statSync(join("public",file)).isFile(),file);
}
console.log("Checked", files.length, "scripts and", ids.length, "HTML ids");
