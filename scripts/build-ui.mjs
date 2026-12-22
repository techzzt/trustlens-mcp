import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "dist", "ui");
const outFile = path.join(outDir, "audit.html");

// Bundle UI TS + CSS into single self-contained HTML
async function main() {
  const result = await build({
    entryPoints: [path.join(rootDir, "ui", "app.ts")],
    bundle: true,
    minify: true,
    format: "iife",
    target: ["es2022"],
    write: false,
  });

  const jsCode = result.outputFiles[0]?.text ?? "";
  const cssCode = fs.readFileSync(path.join(rootDir, "ui", "styles.css"), "utf8");

  // Escape closing tags inside inline script/style blocks
  const safeJs = jsCode.replace(/<\/script/gi, "<\\/script");
  const safeCss = cssCode.replace(/<\/style/gi, "<\\/style");

  const html = [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '  <meta charset="UTF-8" />',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    "  <title>TrustLens</title>",
    `  <style>${safeCss}</style>`,
    "</head>",
    "<body>",
    '  <div id="app"></div>',
    `  <script>${safeJs}</script>`,
    "</body>",
    "</html>",
  ].join("\n");

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outFile, html, "utf8");
  process.stdout.write(`Built ${outFile} (${Buffer.byteLength(html, "utf8")} bytes)\n`);
}

main().catch((err) => {
  process.stderr.write(`UI build failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
