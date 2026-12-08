// ─── Types ───
export interface BlogAuthor {
  name: string;
  designation: string;
  avatar: string;
}

export interface Citation {
  id?: string;
  title: string;
  source: string;
  url?: string;
  author?: string;
  year?: number | string;
  relevance?: string;
}

export interface BlogPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  type?: string;
  citations?: Citation[];
  coverImage: string;
  tags: string[];
  category: string;
  author: BlogAuthor;
  seo: { metaTitle: string; metaDescription: string; keywords: string[] };
  source: "ai-agent" | "manual";
  sourceArticles?: { title: string; url: string }[];
  status: "draft" | "published" | "scheduled";
  publishedAt: unknown;
  updatedAt?: unknown;
  modifiedAt?: unknown;
  socialShares: { platform: string; url: string; sharedAt: unknown }[];
  readTime: number;
  views: number;
  likes: number;
  commentsCount: number;
}

export interface EditorialCategory {
  id: string;
  label: string;
  count?: number;
}

export const CORE_EDITORIAL_CATEGORIES: EditorialCategory[] = [
  { id: "all", label: "All Dispatches" },
  { id: "architecture", label: "Systems Architecture" },
  { id: "ai", label: "AI & Neural Systems" },
  { id: "backend", label: "Backend & Cloud" },
  { id: "mobile", label: "Mobile & Native" },
  { id: "security", label: "Security & Zero-Trust" },
  { id: "distributed", label: "Distributed Systems" },
  { id: "devops", label: "DevOps & SRE" },
  { id: "performance", label: "Performance & Concurrency" },
  { id: "agentic", label: "Autonomous Agents" },
];

export interface EditorialTypeMeta {
  id: string;
  label: string;
  badgeClass: string;
  count?: number;
}

export const EDITORIAL_TYPES: EditorialTypeMeta[] = [
  { id: "all", label: "All Formats", badgeClass: "bg-white/10 text-gray-300 border-white/10" },
  { id: "architecture", label: "Architecture Blueprint", badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  { id: "deep-dive", label: "Deep Dive", badgeClass: "bg-purple-500/15 text-purple-300 border-purple-500/30" },
  { id: "case-study", label: "Case Study", badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  { id: "benchmark", label: "Benchmark & Perf", badgeClass: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30" },
  { id: "research-brief", label: "Research Brief", badgeClass: "bg-blue-500/15 text-blue-300 border-blue-500/30" },
];

export function getPostEditorialType(post: BlogPost): EditorialTypeMeta {
  if (post.type) {
    const normalized = post.type.toLowerCase().trim();
    if (normalized.includes("architecture") || normalized.includes("blueprint")) {
      return EDITORIAL_TYPES.find((t) => t.id === "architecture")!;
    }
    if (normalized.includes("deep") || normalized.includes("dive") || normalized.includes("spec")) {
      return EDITORIAL_TYPES.find((t) => t.id === "deep-dive")!;
    }
    if (normalized.includes("benchmark") || normalized.includes("perf")) {
      return EDITORIAL_TYPES.find((t) => t.id === "benchmark")!;
    }
    if (normalized.includes("case") || normalized.includes("study")) {
      return EDITORIAL_TYPES.find((t) => t.id === "case-study")!;
    }
  }

  const text = `${post.title} ${post.excerpt || ""} ${(post.tags || []).join(" ")}`.toLowerCase();
  if (text.startsWith("architectural deep dive") || text.includes("architecture blueprint") || text.includes("systems architecture") || text.includes("topology specification")) {
    return EDITORIAL_TYPES.find((t) => t.id === "architecture")!;
  }
  if (text.includes("deep dive") || text.includes("inside the mechanics") || text.includes("reverse engineering") || text.includes("distillation")) {
    return EDITORIAL_TYPES.find((t) => t.id === "deep-dive")!;
  }
  if (text.includes("case study") || text.includes("shift back") || text.includes("shopify") || text.includes("migration") || text.includes("beyond the bridge")) {
    return EDITORIAL_TYPES.find((t) => t.id === "case-study")!;
  }
  if (text.includes("benchmark") || text.includes("latency") || text.includes("throughput") || text.includes("tradeoff") || text.includes("metric")) {
    return EDITORIAL_TYPES.find((t) => t.id === "benchmark")!;
  }
  if (text.includes("architecture") || text.includes("topology") || text.includes("microservice") || text.includes("systems") || text.includes("blueprint")) {
    return EDITORIAL_TYPES.find((t) => t.id === "architecture")!;
  }
  return EDITORIAL_TYPES.find((t) => t.id === "research-brief")!;
}

export function matchesCategory(post: BlogPost, catId: string): boolean {
  if (catId === "all") return true;
  const postCat = (post.category || "").toLowerCase();
  const tagsStr = (post.tags || []).join(" ").toLowerCase();
  const titleStr = (post.title || "").toLowerCase();
  const slugCat = postCat.replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");

  if (slugCat === catId) return true;

  if (catId === "architecture") {
    return postCat.includes("architecture") || postCat.includes("infra") || tagsStr.includes("architecture") || titleStr.includes("architectur");
  }
  if (catId === "ai") {
    return postCat.includes("ai") || postCat.includes("machine") || tagsStr.includes("ai") || tagsStr.includes("llm") || tagsStr.includes("model") || tagsStr.includes("neural");
  }
  if (catId === "backend") {
    return postCat.includes("backend") || postCat.includes("infra") || tagsStr.includes("backend") || tagsStr.includes("microservices") || tagsStr.includes("cloudnative") || tagsStr.includes("cloud");
  }
  if (catId === "mobile") {
    return postCat.includes("mobile") || postCat.includes("ux") || tagsStr.includes("swift") || tagsStr.includes("kotlin") || tagsStr.includes("reactnative") || tagsStr.includes("android") || tagsStr.includes("ios");
  }
  if (catId === "security") {
    return postCat.includes("security") || tagsStr.includes("security") || tagsStr.includes("defense") || tagsStr.includes("evasion") || tagsStr.includes("zero-trust") || tagsStr.includes("watermark");
  }
  if (catId === "distributed") {
    return postCat.includes("distributed") || tagsStr.includes("distributed") || tagsStr.includes("distributedsystems") || tagsStr.includes("concurrency");
  }
  if (catId === "devops") {
    return postCat.includes("devops") || postCat.includes("deploy") || postCat.includes("infra") || tagsStr.includes("devops") || tagsStr.includes("docker") || tagsStr.includes("kubernetes") || tagsStr.includes("cloudnative");
  }
  if (catId === "performance") {
    return postCat.includes("performance") || tagsStr.includes("performance") || tagsStr.includes("concurrency") || tagsStr.includes("latency") || tagsStr.includes("optimization");
  }
  if (catId === "agentic") {
    return postCat.includes("agent") || tagsStr.includes("agent") || tagsStr.includes("autonomous") || tagsStr.includes("multi-agent") || tagsStr.includes("loragent") || tagsStr.includes("lorapok");
  }
  return false;
}
