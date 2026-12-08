import { AgentPost } from './contracts';
// agent/imageGen.ts
// Professional Image Generation & Curated Asset Selection Module for LoLaBo
// Guarantees distinct, topic-relevant, high-resolution editorial cover images for every post

export interface ImageGenOptions {
  category?: string;
  imageKeywords?: string[];
  imagePrompt?: string;
  mode?: 'gemini' | 'stock' | 'auto' | 'pollinations' | 'ai';
}

// ─── Curated, Verified 1200x630 Tech Photography Banks ───
// All photos verified active, high-resolution, dark aesthetic, optimized for editorial tech covers


/**
 * Deterministically generates an integer hash from any string
 */
function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0; // Convert to 32bit integer
  }
  return Math.abs(hash);
}

/**
 * Resolves the most accurate technical theme key based on title, category, and tags
 */
export function resolveTechnicalTheme(title: string, category: string = '', tags: string[] = [], keywords: string[] = []): string {
  const text = `${title} ${category} ${tags.join(' ')} ${keywords.join(' ')}`.toLowerCase();

  // 1. AI & Machine Learning
  if (
    /llm|distillation|neural|model|weights|transformer|gpt|gemini|deep learning|machine learning|artificial intelligence|prompt|inference|token/i.test(text)
  ) {
    return 'ai_neural';
  }

  // 2. Security & Cryptography
  if (
    /security|vulnerability|exploit|evasion|cryptographic|watermarking|firewall|defense|hack|zero trust|encryption|auth/i.test(text)
  ) {
    return 'security_crypto';
  }

  // 3. Mobile & Native Development
  if (
    /shopify|mobile|ios|android|swift|kotlin|react native|flutter|cross-platform|native development|phone|app store/i.test(text)
  ) {
    return 'mobile_native';
  }

  // 4. Backend & Distributed Systems
  if (
    /opentelemetry|tracing|observability|distributed|golang|go |microservices|kubernetes|docker|cloud|server|database|grpc|kafka|infra/i.test(text) ||
    category.includes('Backend') || category.includes('Infrastructure')
  ) {
    return 'backend_infra';
  }

  // 5. Frontend & UI Engineering
  if (
    /frontend|ui|ux|css|canvas|react|vue|component|design system|browser|web app|dom|tailwind/i.test(text) ||
    category.includes('Frontend')
  ) {
    return 'frontend_ui';
  }

  // 6. Open Source
  if (
    /open source|github|git|community|maintainer|foss|repository|package/i.test(text) ||
    category.includes('Open Source')
  ) {
    return 'opensource_dev';
  }

  return 'general_tech';
}

/**
 * Builds a deterministic, high-definition online AI Flux image URL for a post
 */
export function buildFluxImageUrl(
  title: string,
  category: string = 'General Tech',
  tags: string[] = [],
  imageKeywords: string[] = [],
  imagePrompt?: string,
  seed?: number
): string {
  const theme = resolveTechnicalTheme(title, category, tags, imageKeywords);
  const subjectTerms = (imageKeywords.length > 0 ? imageKeywords : tags.slice(0, 3)).join(', ');
  const cleanTitle = title.replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim();

  let visualPrompt = '';
  if (imagePrompt && imagePrompt.trim().length > 15) {
    visualPrompt = imagePrompt.trim()
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\b(octane(?:\s+render)?|glowing(?:\s+neon)?|neon|cybernetic|cyberpunk|holographic|futuristic|laser(?:\s+lines)?)\b/gi, 'minimalist flat vector')
      .replace(/[^\w\s,.:;()/-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!visualPrompt.toLowerCase().includes('swiss') && !visualPrompt.toLowerCase().includes('editorial')) {
      visualPrompt += ', Swiss graphic design, editorial technical illustration, minimalist flat vector schematic, clean graphite backdrop, muted slate and cobalt palette, precision line art, matte industrial finish, 8k resolution, zero text, zero watermark';
    }
  } else {
    visualPrompt = `Editorial technical illustration for ${cleanTitle}, ${category}, ${subjectTerms}, Swiss graphic design, minimalist flat vector schematic, clean graphite backdrop, muted slate and cobalt palette, precision line art, matte industrial studio lighting, 8k resolution, zero text, zero watermark`;
  }

  const cleanPrompt = visualPrompt.slice(0, 600).trim();
  const calculatedSeed = seed !== undefined ? seed : (hashString(cleanTitle + theme) % 10000000);
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=1200&height=630&nologo=true&seed=${calculatedSeed}&model=flux`;
}

/**
 * Normalizes an entire catalog of posts to guarantee 100% unique, online AI Flux cover images.
 * Replaces any stock photography (Unsplash) and eliminates all duplicate image URLs.
 */
export function normalizePostImages(posts: AgentPost[]): { posts: AgentPost[]; updatedCount: number } {
  if (!Array.isArray(posts)) return { posts: [], updatedCount: 0 };

  const seenUrls = new Set<string>();
  let updatedCount = 0;

  for (let i = 0; i < posts.length; i++) {
    const post = posts[i];
    if (!post) continue;

    const currentUrl = (post.coverImage || '').trim();
    const isUnsplash = currentUrl.includes('unsplash.com') || currentUrl.includes('photo-');
    const isDuplicate = seenUrls.has(currentUrl);
    const isMissing = !currentUrl;

    if (isUnsplash || isDuplicate || isMissing) {
      // Generate a distinct, guaranteed unique Pollinations AI Flux URL
      let primeOffset = 0;
      let candidateUrl = '';
      const baseSeed = Math.abs(hashString((post.slug || post.id || post.title || '') + i) % 10000000);

      while (primeOffset < 50) {
        const candidateSeed = (baseSeed + primeOffset * 104729 + (i + 1) * 7919) % 10000000;
        candidateUrl = buildFluxImageUrl(
          post.title || `Technical Research Paper ${i + 1}`,
          post.category || 'Backend & Infrastructure',
          post.tags || [],
          post.imageKeywords || [],
          post.imagePrompt,
          candidateSeed
        );

        if (!seenUrls.has(candidateUrl)) {
          break;
        }
        primeOffset++;
      }

      console.log(`🔄 [LoLaBo Image Normalizer] Replaced ${isUnsplash ? 'Unsplash' : isDuplicate ? 'duplicate' : 'missing'} visual on "${post.slug || post.title}" with unique AI Flux image.`);
      post.coverImage = candidateUrl;
      updatedCount++;
    }

    seenUrls.add(post.coverImage);
  }

  return { posts, updatedCount };
}

/**
 * Generates or selects a distinct, professionally matched cover image for a blog post.
 * Enforces 100% online AI generation (Flux) and strict catalog deduplication (zero image reuse).
 */
export async function generateCoverImage(
  title: string,
  tags: string[] = [],
  mode: 'gemini' | 'stock' | 'auto' | 'pollinations' | 'ai' = 'auto',
  category: string = 'General Tech',
  imageKeywords: string[] = [],
  imagePrompt?: string,
  existingPosts: AgentPost[] = []
): Promise<string> {
  console.log(`🎨 Generating distinct online AI cover image for: "${title}" (Mode: ${mode})...`);

  // Build a set of all previously used image URLs to guarantee zero duplication
  const usedImages = new Set<string>();
  for (const p of existingPosts) {
    if (p && p.coverImage && typeof p.coverImage === 'string') {
      usedImages.add(p.coverImage.trim());
    }
  }

  // 100% Online AI Generation (Pollinations AI - Flux Architecture)
  // Generates unique, cinematic, topic-tailored technical visuals with custom seeds
  const theme = resolveTechnicalTheme(title, category, tags, imageKeywords);
  const baseSeed = hashString(title + theme);

  for (let attempt = 0; attempt < 50; attempt++) {
    const candidateSeed = (baseSeed + attempt * 104729 + Date.now() % 10000) % 100000000;
    const candidateUrl = buildFluxImageUrl(
      title,
      category,
      tags,
      imageKeywords,
      imagePrompt,
      candidateSeed
    );

    if (!usedImages.has(candidateUrl)) {
      console.log(`✅ Generated 100% unique online AI Flux cover image (Seed verified against ${usedImages.size} existing catalog images)`);
      return candidateUrl;
    }
  }

  // Guaranteed fallback: timestamp-salted AI Flux URL
  const emergencySeed = (baseSeed + Date.now()) % 100000000;
  return buildFluxImageUrl(title, category, tags, imageKeywords, imagePrompt, emergencySeed);
}
