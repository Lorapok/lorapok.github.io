import fs from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { isSafeBlogSlug } from "./src/lib/seoMetadata.mjs";

function publishedPosts() {
  const posts = JSON.parse(fs.readFileSync("public/blog/posts.json", "utf8"));
  return posts.filter((post: { slug?: string; status?: string; source?: string; gate?: string }) =>
    isSafeBlogSlug(post.slug) &&
    (post.status || "published") === "published" &&
    (post.source === "manual" || (post.source === "ai-agent" && post.gate === "passed"))
  );
}

function blogCatalogPlugin(): Plugin {
  const send = (body: unknown, response: { setHeader: (name: string, value: string) => void; end: (chunk: string) => void }) => {
    response.setHeader("content-type", "application/json; charset=utf-8");
    response.end(JSON.stringify(body));
  };
  const handle = (url: string | undefined, response: { setHeader: (name: string, value: string) => void; end: (chunk: string) => void }, next: () => void) => {
    const path = url?.split("?")[0] || "";
    if (path === "/blog/catalog.json") {
      send(publishedPosts().map((post: { content?: string }) => ({ ...post, content: "" })), response);
      return;
    }
    const article = path.match(/^\/blog\/data\/([a-z0-9-]+)\.json$/);
    if (article) {
      const posts = publishedPosts();
      send(posts.map((post: { slug?: string; content?: string }) => post.slug === article[1] ? post : { ...post, content: "" }), response);
      return;
    }
    next();
  };
  return {
    name: "lorapok-blog-catalog",
    configureServer(server) {
      server.middlewares.use((req, res, next) => handle(req.url, res, next));
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), blogCatalogPlugin()],
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8088",
    },
  },
  build: {
    manifest: true,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Keep route-only dependencies (including Motion) out of the public entry.
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (id.includes("node_modules/framer-motion")) {
            return "vendor-motion";
          }
          if (id.includes("node_modules/firebase")) {
            return "vendor-firebase";
          }
          if (id.includes("node_modules/react-router") || id.includes("node_modules/react-router-dom")) {
            return "vendor-router";
          }
        },
      },
    },
  },
});
