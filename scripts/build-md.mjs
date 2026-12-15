// Bundles the used Material Web components into public/md-bundle.js.
// Run: npm install --no-save --package-lock=false @material/web@2.5.0 esbuild@0.25.12
//      node scripts/build-md.mjs
// If the esbuild binary is missing ("installed for another platform"),
// run `node node_modules/esbuild/install.js` once, then rerun.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const result = await build({
  entryPoints: [join(root, "scripts/md-entry.js")],
  outfile: join(root, "public/md-bundle.js"),
  bundle: true,
  format: "esm",
  minify: true,
  target: "es2022",
  legalComments: "none",
  logLevel: "info",
});

if (result.errors.length) process.exitCode = 1;
