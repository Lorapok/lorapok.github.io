/** Data shared by catalog, generation and distribution boundaries. */
export interface AgentCitation {
  id?: string; title?: string; source?: string; url?: string;
  author?: string; year?: string | number; relevance?: string;
}
export interface AgentPost {
  id?: string; slug?: string; title?: string; excerpt?: string; content?: string;
  category?: string; type?: string; source?: string; status?: string; gate?: string;
  publishedAt?: string; createdAt?: string; updatedAt?: string;
  coverImage?: string; imagePrompt?: string; imageKeywords?: string[];
  architectureImage?: string; benchmarkImage?: string;
  tags?: string[]; citations?: AgentCitation[]; readTime?: number;
  author?: { name?: string; designation?: string; avatar?: string };
  seo?: { metaTitle?: string; metaDescription?: string; keywords?: string[] };
  peerReview?: { decision?: string; score?: number; [key: string]: unknown };
  gateReasons?: string[]; modelUsed?: string; editorialTier?: string;
  figures?: Array<{ id: string; caption: string; url: string; type: string; mermaid?: string }>;
  model?: string; engine?: string;
  [key: string]: unknown;
}
export interface AgentConfig {
  isEnabled?: boolean; intervalHours?: number; lastRunAt?: string | { toDate(): Date };
  writingProvider?: string; imageGenMode?: 'gemini' | 'stock' | 'auto' | 'pollinations' | 'ai';
  enabledSocials?: string[]; targetAudience?: string; tone?: string;
  editorialMode?: string; researchFocus?: string; categoryFocus?: string;
  maxRefinementPasses?: number; autoPublishPassed?: boolean;
  autoDistributePassed?: boolean; triggerRequested?: boolean;
  isResearch?: boolean; isResearchMode?: boolean;
  [key: string]: unknown;
}
export interface ProviderResponse {
  error?: { message?: string; code?: number; status?: string };
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>;
  choices?: Array<{ message?: { content?: string } }>;
  [key: string]: unknown;
}
export const runtimeProcess: NodeJS.Process & { loadEnvFile?: (file: string) => void } = process;
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
export interface ServiceRequest extends AgentPost {
  force?: boolean | string; topic?: string; threshold?: number | string;
}
export class ServiceInputError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}
export function parseServiceRequest(value: unknown): ServiceRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ServiceInputError('Request body must be an object');
  const fields = value as Record<string, unknown>;
  for (const field of ['topic', 'title', 'slug', 'excerpt', 'category', 'coverImage', 'type']) {
    if (fields[field] !== undefined && typeof fields[field] !== 'string') throw new ServiceInputError(`Invalid ${field}`);
  }
  if (fields.tags !== undefined && (!Array.isArray(fields.tags) || fields.tags.some((tag) => typeof tag !== 'string'))) throw new ServiceInputError('Invalid tags');
  if (fields.readTime !== undefined && (typeof fields.readTime !== 'number' || !Number.isFinite(fields.readTime))) throw new ServiceInputError('Invalid readTime');
  if (fields.author !== undefined) {
    if (!fields.author || typeof fields.author !== 'object' || Array.isArray(fields.author)) throw new ServiceInputError('Invalid author');
    for (const value of Object.values(fields.author)) if (typeof value !== 'string') throw new ServiceInputError('Invalid author field');
  }
  if (fields.force !== undefined && !['boolean', 'string'].includes(typeof fields.force)) throw new ServiceInputError('Invalid force flag');
  if (fields.threshold !== undefined && (!['number', 'string'].includes(typeof fields.threshold) || !Number.isFinite(Number(fields.threshold)) || Number(fields.threshold) < 0 || Number(fields.threshold) > 1)) throw new ServiceInputError('Invalid threshold');
  return fields as ServiceRequest;
}
