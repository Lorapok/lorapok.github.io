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
exports.detectEditorialFormat = detectEditorialFormat;
exports.buildDiscordPayload = buildDiscordPayload;
exports.buildProjectVisualPayload = buildProjectVisualPayload;
exports.postProjectVisualToDiscord = postProjectVisualToDiscord;
exports.postToDiscord = postToDiscord;
exports.distributeSocially = distributeSocially;
const contracts_1 = require("./contracts");
// agent/distributor.ts
// Social Media Distribution Module for LoLaBo
// Produces executive, professional Discord rich embeds and social notifications
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const security_1 = require("./security");
// ─── Environment Auto-loading ───
try {
    const rootEnv = path.resolve(__dirname, '../.env');
    const localEnv = path.resolve(__dirname, '.env');
    if (typeof contracts_1.runtimeProcess.loadEnvFile === 'function') {
        if (fs.existsSync(localEnv)) {
            contracts_1.runtimeProcess.loadEnvFile(localEnv);
        }
        else if (fs.existsSync(rootEnv)) {
            contracts_1.runtimeProcess.loadEnvFile(rootEnv);
        }
    }
}
catch { /* Optional source unavailable; retain the existing fallback. */ }
const CATEGORY_COLORS = {
    'AI & Machine Learning': 0xc084fc, // Neon Orchid
    'Backend & Infrastructure': 0x67ff8f, // Emerald Cyber Green
    'Security': 0xef4444, // Coral Red
    'Frontend Engineering': 0xf59e0b, // Cyber Amber Gold
    'Mobile & UX': 0x38bdf8, // Bioluminescent Cyan
    'Open Source': 0x10b981, // Deep Teal Green
    'General Tech': 0x6366f1 // Indigo Neon
};
/**
 * Classifies an article into an authoritative editorial format
 */
function detectEditorialFormat(title, content) {
    const t = (title || '').toLowerCase();
    const c = (content || '').toLowerCase();
    if (t.includes('architecture') || t.includes('mesh') || t.includes('system') || t.includes('distributed') || t.includes('topology')) {
        return 'ARCHITECTURE BLUEPRINT';
    }
    if (t.includes('reverse engineering') || t.includes('deconstruct') || t.includes('inside') || t.includes('deep dive') || t.includes('mechanics')) {
        return 'DEEP DIVE';
    }
    if (t.includes('benchmark') || t.includes('performance') || t.includes('latency') || t.includes('throughput') || t.includes('concurrency')) {
        return 'BENCHMARK & PERF';
    }
    if (t.includes('shift') || t.includes('pivot') || t.includes('transition') || t.includes('why') || t.includes('returned')) {
        return 'CASE STUDY';
    }
    if (c.includes('rfc') || c.includes('formal verification') || c.includes('kernel')) {
        return 'SYSTEMS RESEARCH';
    }
    return 'RESEARCH BRIEF';
}
/**
 * Builds an enterprise-grade, aesthetic Discord rich embed payload
 */
function buildDiscordPayload(post) {
    const rawTags = Array.isArray(post.tags) ? post.tags : ['LorapokLabs', 'Lorapok'];
    const hasCitations = (Array.isArray(post.citations) && post.citations.length > 0) || rawTags.includes('CitationsAvailable');
    const hashtags = Array.from(new Set([
        '#LorapokLabs',
        '#Lorapok',
        ...(hasCitations ? ['#CitationsAvailable', '#PeerReviewed'] : []),
        ...rawTags.map((t) => '#' + String(t).trim().replace(/^#/, '').replace(/[^a-zA-Z0-9]/g, ''))
    ])).join(' ');
    const canonicalUrl = `https://lorapok.tech/blog/${post.slug}/`;
    const embedColor = CATEGORY_COLORS[post.category] || 0x38bdf8;
    const editorialFormat = post.type || detectEditorialFormat(post.title, post.content);
    const authorName = post.author?.name || 'Dr. Larva';
    const authorTitle = post.author?.designation || 'Systems Intelligence';
    const authorAvatar = post.author?.avatar || '🧬';
    const citationsCount = Array.isArray(post.citations) ? post.citations.length : (hasCitations ? 4 : 0);
    // Sanitize title and excerpt strictly for Discord embed limits
    const cleanTitle = (post.title || 'Autonomous Technical Dispatch')
        .replace(/^#+\s*/, '')
        .replace(/^\*\*|\*\*$/g, '')
        .trim();
    const displayTitle = cleanTitle.length > 200 ? cleanTitle.slice(0, 197) + '...' : cleanTitle;
    const rawExcerpt = (post.excerpt || cleanTitle).replace(/^#+\s+/g, '').trim();
    const cleanExcerpt = rawExcerpt.length > 800 ? rawExcerpt.slice(0, 797) + '...' : rawExcerpt;
    const neuralEngine = post.engine || post.model || 'Google Gemini 3.6 Flash';
    return {
        username: "LoLaBo • Lorapok Labs",
        avatar_url: "https://lorapok.tech/assets/lolabo-apple-touch-icon.png",
        content: `⚡ **NEW TECHNICAL DISPATCH** | **LoLaBo Intelligence Engine**\n> 🌐 **Full Architecture Breakdown:** [${displayTitle}](${canonicalUrl})`,
        embeds: [
            {
                title: `[ ${editorialFormat} ] ${displayTitle}`,
                url: canonicalUrl,
                description: `> *${cleanExcerpt}*\n\nRead the full investigation on **[lorapok.tech/blog](${canonicalUrl})** or subscribe via [RSS Feed](https://lorapok.tech/blog/rss.xml).`,
                color: embedColor,
                author: {
                    name: `${authorAvatar} ${authorName} — ${authorTitle}`,
                    url: "https://lorapok.tech/blog",
                    icon_url: "https://lorapok.tech/assets/lolabo-apple-touch-icon.png"
                },
                fields: [
                    {
                        name: "📂 Core Domain",
                        value: `\`${post.category || "General Tech"}\``,
                        inline: true
                    },
                    {
                        name: "⏱️ Read Time",
                        value: `\`${post.readTime || 5} min read\``,
                        inline: true
                    },
                    {
                        name: "🏷️ Editorial Format",
                        value: `\`[ ${editorialFormat} ]\``,
                        inline: true
                    },
                    ...(citationsCount > 0 ? [{
                            name: "📚 Technical Citations",
                            value: `\`${citationsCount} Sources\` • \`Formal Reference Included\``,
                            inline: true
                        }] : []),
                    {
                        name: "🧠 Neural Engine",
                        value: `\`${neuralEngine}\``,
                        inline: true
                    },
                    {
                        name: "💾 Persistence Layer",
                        value: "`Cloud Firestore • Lorapok Labs`",
                        inline: true
                    },
                    {
                        name: "🛡️ Verification",
                        value: "`100% Autonomous • Zero-Downtime`",
                        inline: true
                    },
                    {
                        name: "🏷️ Topics & Tags",
                        value: hashtags.length > 1000 ? hashtags.slice(0, 997) + '...' : hashtags,
                        inline: false
                    },
                    {
                        name: "🔗 Direct Access",
                        value: `👉 **[Launch Interactive Reader](${canonicalUrl})** • [View Repository](https://github.com/Lorapok/lorapok.github.io) • [XML Feed](https://lorapok.tech/blog/rss.xml)`,
                        inline: false
                    }
                ],
                image: (post.coverImage && typeof post.coverImage === 'string' && post.coverImage.startsWith('http'))
                    ? { url: post.coverImage }
                    : undefined,
                footer: {
                    text: `⚡ LoLaBo Autonomous Dispatch • Lorapok Labs Microservice Engine v2.0 • #LorapokLabs`,
                    icon_url: "https://lorapok.tech/assets/apple-touch-icon.png"
                },
                timestamp: post.publishedAt ? new Date(post.publishedAt).toISOString() : new Date().toISOString()
            }
        ]
    };
}
/**
 * Builds a project-specific visual announcement without routing it through the
 * blog-only payload or inventing an article URL.
 */
function buildProjectVisualPayload(project) {
    const projectUrl = project.url.startsWith('https://')
        ? project.url
        : 'https://lorapok.tech/projects/';
    const imageUrl = project.imageUrl.startsWith('https://lorapok.tech/')
        ? project.imageUrl
        : undefined;
    const archiveLink = project.driveFolderUrl?.startsWith('https://drive.google.com/')
        ? project.driveFolderUrl
        : undefined;
    return {
        username: 'Loragent • Lorapok Labs',
        avatar_url: 'https://lorapok.tech/assets/apple-touch-icon.png',
        content: `🖼️ **PROJECT VISUAL REFRESH** | **${project.name}**`,
        embeds: [
            {
                title: project.name,
                url: projectUrl,
                description: `${project.tagline}\n\nA new project-specific 16:9 product visual is now live in the Lorapok Labs catalog.`,
                color: 0x67ff8f,
                fields: [
                    { name: 'Product domain', value: `\`${project.category}\``, inline: true },
                    { name: 'Production route', value: '`Loragent visual pipeline`', inline: true },
                    { name: 'Web format', value: '`1280 × 720 WebP`', inline: true },
                    {
                        name: 'Links',
                        value: [
                            `[Open project](${projectUrl})`,
                            '[Browse the catalog](https://lorapok.tech/projects/)',
                            ...(archiveLink ? [`[Full-resolution Drive archive](${archiveLink})`] : []),
                        ].join(' • '),
                        inline: false,
                    },
                ],
                image: imageUrl ? { url: imageUrl } : undefined,
                footer: {
                    text: 'Loragent Visual Production Pipeline • Lorapok Labs',
                    icon_url: 'https://lorapok.tech/assets/apple-touch-icon.png',
                },
                timestamp: new Date().toISOString(),
            },
        ],
    };
}
async function postProjectVisualToDiscord(project, customWebhook) {
    const webhookUrl = customWebhook || process.env.DISCORD_WEBHOOK_URL;
    if (!webhookUrl?.trim()) {
        return { platform: 'discord', status: 'skipped', reason: 'No Discord webhook is configured.' };
    }
    const parsedWebhook = (0, security_1.parseAllowedDiscordWebhook)(webhookUrl);
    if (!parsedWebhook) {
        return { platform: 'discord', status: 'error', error: 'Discord webhook destination is not allowed.' };
    }
    try {
        const response = await fetch(parsedWebhook.toString(), {
            method: 'POST',
            redirect: 'error',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(buildProjectVisualPayload(project)),
        });
        if (response.ok || response.status === 204) {
            return { platform: 'discord', status: 'success', statusCode: response.status };
        }
        const error = await response.text().catch(() => '');
        return { platform: 'discord', status: 'failed', statusCode: response.status, error };
    }
    catch (error) {
        return {
            platform: 'discord',
            status: 'error',
            error: error instanceof Error ? (0, contracts_1.errorMessage)(error) : 'Unknown Discord delivery error',
        };
    }
}
async function postToDiscord(post, customWebhook) {
    const webhookUrl = customWebhook || process.env.DISCORD_WEBHOOK_URL;
    if (!webhookUrl || !webhookUrl.trim()) {
        console.log("ℹ️ [Discord Broadcast] No DISCORD_WEBHOOK_URL configured. (Set DISCORD_WEBHOOK_URL in .env or Firestore to enable live broadcast).");
        return {
            platform: 'discord',
            status: 'skipped',
            reason: 'No DISCORD_WEBHOOK_URL provided in .env or Firestore configuration.'
        };
    }
    const parsedWebhook = (0, security_1.parseAllowedDiscordWebhook)(webhookUrl);
    if (!parsedWebhook) {
        return { platform: 'discord', status: 'error', error: 'Discord webhook destination is not allowed.' };
    }
    console.log("📢 [Discord Broadcast] Broadcasting through the protected deployment webhook...");
    const payload = buildDiscordPayload(post);
    try {
        const res = await fetch(parsedWebhook.toString(), {
            method: 'POST',
            redirect: 'error',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (res.ok || res.status === 204) {
            console.log(`✅ [Discord Broadcast] Announcement successfully delivered! (HTTP ${res.status})`);
            return { platform: 'discord', status: 'success', statusCode: res.status };
        }
        else {
            const errText = await res.text().catch(() => '');
            console.error(`❌ [Discord Broadcast] Webhook failed (HTTP ${res.status}): ${errText}`);
            return { platform: 'discord', status: 'failed', statusCode: res.status, error: errText };
        }
    }
    catch (err) {
        console.error(`💥 [Discord Broadcast] Exception sending to webhook:`, (0, contracts_1.errorMessage)(err));
        return { platform: 'discord', status: 'error', error: (0, contracts_1.errorMessage)(err) };
    }
}
async function distributeSocially(post, enabledSocials, customDiscordWebhook) {
    console.log(`📢 Distributing post socially: ${enabledSocials.join(', ')}`);
    const results = [];
    if (enabledSocials.includes('discord')) {
        results.push(await postToDiscord(post, customDiscordWebhook));
    }
    if (enabledSocials.includes('twitter')) {
        results.push(await postToTwitter());
    }
    if (enabledSocials.includes('linkedin')) {
        results.push(await postToLinkedIn());
    }
    return results;
}
async function postToTwitter() {
    return { platform: 'twitter', status: 'pending_setup' };
}
async function postToLinkedIn() {
    return { platform: 'linkedin', status: 'pending_setup' };
}
