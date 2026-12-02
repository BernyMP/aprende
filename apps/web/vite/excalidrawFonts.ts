// @effect-diagnostics nodeBuiltinImport:off -- Vite plugins run in Node before any Effect runtime.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import type { Plugin } from "vite-plus";

/** Where the app serves Excalidraw's fonts; `EXCALIDRAW_ASSET_PATH` in the app points here. */
const FONTS_ROUTE = "/excalidraw/fonts/";

/**
 * Serves the canvas fonts from the app's own origin, in dev and in the built `dist` the server
 * and desktop app serve, so drawing never fetches them from Excalidraw's CDN fallback. The files
 * come from the installed package; its `exports` map hides them from subpath imports.
 */
export function excalidrawFontsPlugin(): Plugin {
  const fontsDir = NodePath.join(
    NodePath.dirname(NodeURL.fileURLToPath(import.meta.resolve("@excalidraw/excalidraw"))),
    "fonts",
  );
  return {
    name: "aprende:excalidraw-fonts",
    configureServer(server) {
      server.middlewares.use(FONTS_ROUTE, (request, response, next) => {
        const relative = decodeURIComponent((request.url ?? "").split("?")[0] ?? "");
        const file = NodePath.join(fontsDir, relative);
        if (
          !file.startsWith(fontsDir + NodePath.sep) ||
          !NodeFS.statSync(file, { throwIfNoEntry: false })?.isFile()
        )
          return next();
        response.setHeader("Content-Type", "font/woff2");
        response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        NodeFS.createReadStream(file)
          .on("error", (error) => next(error))
          .pipe(response);
      });
    },
    async generateBundle() {
      const files = await NodeFSP.readdir(fontsDir, { recursive: true, withFileTypes: true });
      for (const entry of files) {
        if (!entry.isFile()) continue;
        const file = NodePath.join(entry.parentPath, entry.name);
        this.emitFile({
          type: "asset",
          fileName: `${FONTS_ROUTE.slice(1)}${NodePath.relative(fontsDir, file).split(NodePath.sep).join("/")}`,
          source: await NodeFSP.readFile(file),
        });
      }
    },
  };
}
