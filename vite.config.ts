import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * The built page may only talk to its own origin, Umami analytics (`analytics.ghozy.web.id`), and Google's Gemini API
 * (used only when the user supplies their own API key to translate transcript text). Audio/video recordings never leave
 * the device. Written directly as HTML rather than via Vite's tag descriptor so single quotes stay literal (Vite
 * escapes them to `&#39;`, whose semicolons Cloudflare Zaraz's CSP rewriter splits on).
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://analytics.ghozy.web.id",
  "style-src 'self' 'unsafe-inline'",
  "style-src-elem 'self' 'unsafe-inline'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://generativelanguage.googleapis.com https://analytics.ghozy.web.id",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const contentSecurityPolicy: Plugin = {
  name: "content-security-policy",
  apply: "build",
  transformIndexHtml: (html) => html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
};

/** Stamps a unique cache version into dist/sw.js so deploys drop stale app-shell assets while keeping `kajian-models`. */
const stampServiceWorker: Plugin = {
  name: "stamp-service-worker",
  apply: "build",
  async closeBundle() {
    const swPath = new URL("dist/sw.js", import.meta.url);
    const source = await readFile(swPath, "utf8").catch(() => null);
    if (!source) return;
    const stamp = Date.now().toString(36);
    await writeFile(swPath, source.replace("__BUILD_ID__", stamp));
  },
};

/**
 * Names without capitals, which can't clash on any disk. It also gave every file a new name in 1.1.1: browsers that had
 * kept the start page in place of a script of 1.1 (see public/404.html) would have gone on using it for a month.
 */
const output = { hashCharacters: "base36" } as const;

export default defineConfig({
  input: ["index.html", "changelog.html", "licenses.html"],
  plugins: [react(), tailwindcss(), contentSecurityPolicy, stampServiceWorker],
  // Kumo draws its own icons with Phosphor's. These have the same names, and are from the set that the app uses.
  resolve: { alias: { "@phosphor-icons/react": fileURLToPath(new URL("src/app/kumo-icons.tsx", import.meta.url)) } },
  worker: { format: "es", rolldownOptions: { output } },
  build: { chunkSizeWarningLimit: 1200, rolldownOptions: { output } },
  // Found out about only when a file is opened, these would make the development server reload the page just then.
  optimizeDeps: { include: ["mediabunny", "@mediabunny/ac3"] },
});
