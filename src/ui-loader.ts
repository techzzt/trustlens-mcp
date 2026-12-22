import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Minimal fallback HTML when UI bundle is absent
const FALLBACK_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TrustLens</title>
</head>
<body style="font-family: system-ui, sans-serif; padding: 12px;">
  <strong>TrustLens UI bundle not built.</strong>
  <p>Run <code>npm run build:ui</code> to generate <code>dist/ui/audit.html</code>.</p>
</body>
</html>`;

// Resolve bundled HTML path relative to dist/src
function resolveDefaultHtmlPath(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const distCandidate = path.resolve(currentDir, "../ui/audit.html");

  if (fs.existsSync(distCandidate)) {
    return distCandidate;
  }

  return path.resolve(currentDir, "../../dist/ui/audit.html");
}

// Load single-file MCP App HTML
export function loadAuditAppHtml(): string {
  const override = process.env.TRUSTLENS_APP_HTML?.trim();
  const targetPath = override ? path.resolve(override) : resolveDefaultHtmlPath();

  try {
    if (fs.existsSync(targetPath)) {
      return fs.readFileSync(targetPath, "utf8");
    }
  } catch {
    return FALLBACK_HTML;
  }

  return FALLBACK_HTML;
}
