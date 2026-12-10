import fs from "node:fs";

const origin = (process.env.CONTENT_API_URL || "").replace(/\/+$/, "");
if (!origin) {
  console.log("CONTENT_API_URL is unset; the crawler snapshot keeps the repo catalog.");
  process.exit(0);
}

const response = await fetch(`${origin}/api/posts?content=1`, { headers: { accept: "application/json" } });
if (!response.ok) {
  console.error(`Content API returned ${response.status}`);
  process.exit(1);
}
const posts = await response.json();
if (!Array.isArray(posts)) {
  console.error("Content API did not return a post list");
  process.exit(1);
}
fs.writeFileSync("public/blog/posts.json", JSON.stringify(posts, null, 2) + "\n");
console.log(`Wrote ${posts.length} posts from ${origin}`);
