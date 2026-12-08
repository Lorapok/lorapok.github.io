"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const contracts_1 = require("./contracts");
// agent/catchup.ts
// Autonomous Catch-Up Engine for LoLaBo
// Generates missing articles for elapsed hours using the adaptive Gemini waterfall & multi-image suite
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const collector_1 = require("./collector");
const writer_1 = require("./writer");
const keyManager_1 = require("./keyManager");
const validator_1 = require("./validator");
const catalogPolicy_1 = require("./catalogPolicy");
// Auto-load environment
try {
    const localEnv = path.resolve(__dirname, '.env');
    const rootEnv = path.resolve(__dirname, '../.env');
    if (typeof contracts_1.runtimeProcess.loadEnvFile === 'function') {
        if (fs.existsSync(localEnv))
            contracts_1.runtimeProcess.loadEnvFile(localEnv);
        else if (fs.existsSync(rootEnv))
            contracts_1.runtimeProcess.loadEnvFile(rootEnv);
    }
}
catch { /* Optional source unavailable; retain the existing fallback. */ }
keyManager_1.keyManager.initializeKeys();
const POSTS_JSON_PATH = path.resolve(__dirname, '../public/blog/posts.json');
const NOVEL_RESEARCH_TOPICS = [
    {
        title: "Post-Quantum Cryptographic Key Encapsulation (ML-KEM/Kyber) in Distributed Consensus Fabrics",
        content: "An exhaustive academic treatise examining the integration of lattice-based ML-KEM/FIPS 203 post-quantum key encapsulation mechanisms into Byzantine fault-tolerant consensus layers. Analyzing handshake latency, cipher state enlargement, and hardware-accelerated polynomial multiplication.",
        link: "https://lorapok.tech/blog",
        source: "Lorapok Quantum Systems Research Unit"
    },
    {
        title: "Zero-Copy WebAssembly Edge Sandboxing: Memory Isolation, Linear Memory Boundaries, and Cold-Start Profiling",
        content: "Architectural deep-dive into running untrusted multi-tenant microservices in WebAssembly runtimes with zero-copy linear memory boundaries, Wasmtime epoch interruption, and sub-millisecond cold starts.",
        link: "https://lorapok.tech/blog",
        source: "Lorapok Systems Architecture Lab"
    },
    {
        title: "Formal Verification of Distributed Raft State Invariants using TLA+ and Dafny Proof Assistants",
        content: "Formal verification specification modeling Raft leader completeness, term monotonicity, and log matching properties using TLA+ model checking and Dafny inductive invariant generation.",
        link: "https://lorapok.tech/blog",
        source: "Lorapok Formal Methods Group"
    },
    {
        title: "SIMD-Vectorized Lexical Parsing Engines: Accelerating Structured Telemetry with AVX-512 and ARM Neon",
        content: "Low-level micro-architectural benchmark and evaluation of structural bitmask vectorization, SIMD character classification, and branchless dispatch for gigabyte-per-second serialization pipelines.",
        link: "https://lorapok.tech/blog",
        source: "Lorapok High Performance Computing Unit"
    }
];
function updateSitemapsAndRss(posts) {
    const sitemapDir = path.dirname(POSTS_JSON_PATH);
    const nowIso = new Date().toISOString().split('T')[0];
    let sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
    sitemapXml += `  <url>\n    <loc>https://lorapok.tech/blog</loc>\n    <lastmod>${nowIso}</lastmod>\n    <changefreq>hourly</changefreq>\n    <priority>0.9</priority>\n  </url>\n`;
    for (const p of posts) {
        if (!p.slug)
            continue;
        const pDate = p.publishedAt ? String(p.publishedAt).split('T')[0] : nowIso;
        sitemapXml += `  <url>\n    <loc>https://lorapok.tech/blog/${p.slug}</loc>\n    <lastmod>${pDate}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>\n`;
    }
    sitemapXml += `</urlset>\n`;
    fs.writeFileSync(path.join(sitemapDir, 'sitemap.xml'), sitemapXml, 'utf8');
    let rssXml = `<?xml version="1.0" encoding="UTF-8" ?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n<channel>\n`;
    rssXml += `  <title>LoLaBo — Lorapok Labs Blog</title>\n  <link>https://lorapok.tech/blog</link>\n  <description>Notes on public Lorapok Labs repositories, written from each project's README.</description>\n  <language>en-us</language>\n  <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>\n`;
    for (const p of posts.slice(0, 20)) {
        if (!p.slug)
            continue;
        rssXml += `  <item>\n    <title><![CDATA[${p.title}]]></title>\n    <link>https://lorapok.tech/blog/${p.slug}</link>\n    <guid>https://lorapok.tech/blog/${p.slug}</guid>\n    <pubDate>${new Date(p.publishedAt || Date.now()).toUTCString()}</pubDate>\n    <description><![CDATA[${p.excerpt || p.title}]]></description>\n  </item>\n`;
    }
    rssXml += `</channel>\n</rss>\n`;
    fs.writeFileSync(path.join(sitemapDir, 'rss.xml'), rssXml, 'utf8');
}
async function runCatchUp(targetPostCount = 2) {
    console.log("=================================================================");
    console.log("⚡ [LoLaBo Catch-Up Engine] Starting missing post generation batch...");
    console.log(`🎯 Target posts to generate: ${targetPostCount}`);
    console.log("=================================================================\n");
    let currentPosts = (0, catalogPolicy_1.loadAllForDedup)();
    console.log(`📚 Dedup catalog size: ${currentPosts.length} posts (public notes + archive drafts).`);
    let generatedCount = 0;
    for (let i = 0; i < targetPostCount; i++) {
        console.log(`\n-------------------------------------------------------------`);
        console.log(`📝 [Batch ${i + 1}/${targetPostCount}] Collecting trending tech news or research agenda...`);
        let news = await (0, collector_1.collectNews)(currentPosts);
        if (!news || news.length === 0) {
            console.log("ℹ️ RSS feeds yielded no fresh non-duplicate topics; dispatching from Lorapok Novel Research Agenda...");
            const agendaItem = NOVEL_RESEARCH_TOPICS[i % NOVEL_RESEARCH_TOPICS.length];
            news = [{
                    title: agendaItem.title,
                    content: agendaItem.content,
                    link: agendaItem.link,
                    pubDate: new Date().toISOString(),
                    source: agendaItem.source
                }];
        }
        // Alternate between Flagship Research Treatise and Architectural Deep-Dive
        const isResearchMode = (i % 2 === 0);
        const provider = isResearchMode ? 'gemini-pro' : 'gemini';
        console.log(`🧠 Writing article ${i + 1} (Mode: ${isResearchMode ? 'PRO RESEARCH TREATISE' : 'ARCHITECTURAL DEEP DIVE'})...`);
        const blogPost = await (0, writer_1.writeBlogPost)(news, {
            provider,
            targetAudience: 'Systems Architects & Senior Engineers',
            tone: isResearchMode ? 'Rigorous academic systems engineering with formal proofs' : 'Deep-dive architectural precision',
            isResearch: isResearchMode
        }, currentPosts);
        // Generate slug
        blogPost.slug = blogPost.title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)/g, '');
        // Duplicate Validation
        const val = (0, validator_1.validateDuplicatePost)({ title: blogPost.title, slug: blogPost.slug }, currentPosts);
        if (val.isDuplicate) {
            console.warn(`🛑 Duplicate detected: ${val.reason}. Skipping to next candidate...`);
            continue;
        }
        const postEntry = {
            id: blogPost.slug,
            ...blogPost,
            source: 'ai-agent',
            status: 'draft',
            publishedAt: new Date(Date.now() - (targetPostCount - 1 - i) * 3600000).toISOString()
        };
        (0, catalogPolicy_1.persistDraft)(postEntry);
        currentPosts = (0, catalogPolicy_1.loadAllForDedup)();
        updateSitemapsAndRss((0, catalogPolicy_1.loadPublicPosts)());
        generatedCount++;
        console.log(`✅ Successfully synthesized and cataloged post #${generatedCount}:`);
        console.log(`   📌 Title: "${blogPost.title}"`);
        console.log(`   🏷️  Category: ${blogPost.category} | Type: ${blogPost.type}`);
        console.log(`   🤖 Model Used: ${blogPost.modelUsed} | Tier: ${blogPost.editorialTier}`);
        console.log(`   🖼️  Cover: ${blogPost.coverImage}`);
        console.log(`   📐 Figure 1 (Arch): ${blogPost.architectureImage}`);
        console.log(`   📊 Figure 2 (Bench): ${blogPost.benchmarkImage}`);
        console.log(`   📚 Citations: ${(blogPost.citations || []).length} formal citations`);
        // Polite pause between generations
        if (i < targetPostCount - 1) {
            console.log("⏳ Pausing 4s before next generation cycle...");
            await new Promise(r => setTimeout(r, 4000));
        }
    }
    console.log(`\n=================================================================`);
    console.log(`🎉 [Catch-Up Complete] Generated ${generatedCount} fresh articles.`);
    console.log(`📁 Total posts now in catalog: ${currentPosts.length}`);
    console.log(`=================================================================\n`);
}
if (require.main === module) {
    const count = parseInt(process.argv[2] || '2', 10);
    runCatchUp(count);
}
