import { readFile } from "node:fs/promises";

import { createServer as createViteServer } from "vite";

import type { IncomingMessage, ServerResponse, Server } from "node:http";

function banner(html: string) {
  return html.replace(
    "<body>",
    '<body><div data-qa-banner style="padding:8px;background:#fef3c7;color:#713f12;text-align:center">Synthetic QA data · Changes disappear when this server stops</div>',
  );
}
export async function qaFrontend(server: Server, built: boolean) {
  if (!built) {
    const vite = await createViteServer({
      envDir: false,
      mode: "wallet-qa",
      clearScreen: false,
      server: { middlewareMode: true, host: "127.0.0.1", hmr: { server } },
      plugins: [{ name: "qa-banner", transformIndexHtml: banner }],
    });
    return {
      serve: (req: IncomingMessage, res: ServerResponse) => vite.middlewares(req, res),
      close: () => vite.close(),
    };
  }
  // Serve only generated JS/CSS, favicon and SPA routes from the exact build
  // under test. No dev module transforms, external host or fallback to Vite.
  const dist = new URL("../../dist/", import.meta.url);
  const html = banner(await readFile(new URL("index.html", dist), "utf8"));
  return {
    serve: (req: IncomingMessage, res: ServerResponse) => {
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      res.setHeader("Cache-Control", "no-store");
      if (pathname === "/favicon.svg" || /^\/assets\/[\w.-]+\.(?:js|css)$/.test(pathname)) {
        const contentType = pathname.endsWith(".js")
          ? "text/javascript"
          : pathname.endsWith(".css")
            ? "text/css"
            : "image/svg+xml";
        void readFile(new URL(pathname.slice(1), dist)).then(
          (file) => res.writeHead(200, { "Content-Type": contentType }).end(file),
          () => res.writeHead(404).end(),
        );
        return;
      }
      if (pathname.startsWith("/assets/")) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
    },
    close: () => Promise.resolve(),
  };
}
