// node pack.mjs <program.mjs> <case>/site.mjs : a command and the pages of one case in one packed file, so that the
// pages are seen through the command only.
import { readFileSync } from "node:fs";
import { brotliCompressSync } from "node:zlib";
const src = (f) => readFileSync(f, "utf8"),
  url = (t) => "data:text/javascript;base64," + Buffer.from(t).toString("base64");
const [program, site] = process.argv.slice(2);
const main = src(program)
  .replace(/^#!.*\n/, "")
  .replace('"../src/dom.mjs"', JSON.stringify(url(src(new URL("dom.mjs", import.meta.url)))))
  .replace('"../src/site.mjs"', JSON.stringify(url(src(site))));
console.log(
  `#!/usr/bin/env node\nimport{brotliDecompressSync as b}from"node:zlib";await import("data:text/javascript;base64,"+b(Buffer.from("${brotliCompressSync(main).toString("base64")}","base64")).toString("base64"));`,
);
