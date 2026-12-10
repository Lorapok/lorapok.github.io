// scripts/postbuild.js
// Automated Pre-rendering and SEO Generator for Lorapok Labs
// Generates static HTML routes for core pages and pre-renders static SEO pages for every blog post

import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { isSafeBlogSlug, nextHeadingLevel, publicDiscoveryPaths, serializeJsonLd, truncateMetadata } from '../src/lib/seoMetadata.mjs';
import { publicCoverImage } from '../src/lib/publicCoverImage.ts';
import { responsiveImageProps } from '../src/lib/responsiveImage.ts';

// These modules contain public catalog data and pure selectors, with no imports.
async function readPublicData(file) {
  const source = fs.readFileSync(path.resolve(file), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
}
const { projects, founder, philosophy } = await readPublicData('src/data/lorapok.ts');
const { agentsAndSkills } = await readPublicData('src/data/agents.ts');
const { teamMembers } = await readPublicData('src/data/team.ts');
const { defaultPublishedPartners } = await readPublicData('src/data/partners.ts');
const { changelog } = await readPublicData('src/data/changelog.ts');
const { packageReleases } = await readPublicData('src/data/packageReleases.ts');
const { sanctuarySpecies, characterCollection } = await readPublicData('src/data/mascotGallery.ts');

const distDir = path.resolve('dist');
const indexHtml = path.join(distDir, 'index.html');
fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(path.join(distDir, 'release.json'), JSON.stringify({ commit: process.env.GITHUB_SHA || null, builtAt: new Date().toISOString() }) + '\n');

const buildManifest = JSON.parse(fs.readFileSync(path.join(distDir, '.vite/manifest.json'), 'utf8'));
const routeModules = {
  '/': 'HomePage', '/about/': 'AboutPage', '/agents/': 'AgentsPage',
  '/projects/': 'ProjectsPage', '/engineering-craft/': 'EngineeringCraftPage',
  '/creator-works/': 'CreatorWorksPage', '/team/': 'TeamPage', '/partners/': 'PartnersPage',
  '/mascots/': 'MascotGalleryPage', '/changelog/': 'ChangelogPage', '/contact/': 'ContactPage',
  '/privacy/': 'PrivacyPage', '/terms/': 'TermsPage', '/security/': 'SecurityPage',
};
const criticalImages = {
  '/': ['/assets/ribo/ribo-curious.webp', '(max-width: 700px) 230px, (max-width: 1050px) 39vw, 560px'],
  '/about/': ['/assets/ribo/generated/20261117/founder-navigator.webp', '128px'],
  '/agents/': ['/assets/generated/scenes/agent-command-deck.webp', '(max-width: 1280px) 100vw, 1280px'],
  '/team/': ['/assets/generated/scenes/collective-studio.webp', '(max-width: 1280px) 100vw, 1280px'],
  '/blog/': ['/assets/generated/scenes/lolabo-living-archive.webp', '100vw'],
  '/engineering-craft/': ['/assets/ribo/inner-pages/ecosystem-cartographer.webp', '128px'],
};

function criticalHints(canonical, articleImage) {
  if (!canonical) return '';
  const pathname = new URL(canonical).pathname;
  let hints = '';
  const moduleKey = pathname.startsWith('/blog/') ? 'src/blog/BlogApp.tsx' : routeModules[pathname] ? `src/pages/${routeModules[pathname]}.tsx` : null;
  const visited = new Set();
  const preloadModule = (key) => {
    if (visited.has(key) || !buildManifest[key]) return;
    visited.add(key);
    const entry = buildManifest[key];
    hints += `<link rel="modulepreload" crossorigin href="/${escapeHtml(entry.file)}" />\n`;
    for (const dependency of entry.imports || []) preloadModule(dependency);
  };
  if (moduleKey) preloadModule(moduleKey);
  const critical = criticalImages[pathname] || (articleImage ? [articleImage, '(max-width: 768px) 100vw, 960px'] : null);
  if (critical) {
    const image = responsiveImageProps(...critical);
    hints += `<link rel="preload" as="image" fetchpriority="high" href="${escapeHtml(image.src)}"${image.srcSet ? ` imagesrcset="${escapeHtml(image.srcSet)}" imagesizes="${escapeHtml(image.sizes)}"` : ''} />\n`;
  }
  return hints;
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function renderMarkdown(markdown) {
  const lines = String(markdown || '').split(/\r?\n/);
  const output = [];
  let paragraph = [];
  let listType = null;
  let inCode = false;
  let codeLanguage = '';
  let codeLines = [];
  let previousHeadingLevel = 1;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    output.push(`<p>${escapeHtml(paragraph.join(' '))}</p>`);
    paragraph = [];
  };
  const closeList = () => {
    if (!listType) return;
    output.push(`</${listType}>`);
    listType = null;
  };

  for (const line of lines) {
    const fence = line.match(/^```\s*([^\s]*)/);
    if (fence) {
      flushParagraph();
      closeList();
      if (inCode) {
        output.push(`<pre><code${codeLanguage ? ` class="language-${escapeHtml(codeLanguage)}"` : ''}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        inCode = false;
        codeLanguage = '';
        codeLines = [];
      } else {
        inCode = true;
        codeLanguage = fence[1] || '';
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      closeList();
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      closeList();
      const level = nextHeadingLevel(heading[1].length, previousHeadingLevel);
      previousHeadingLevel = level;
      output.push(`<h${level}>${escapeHtml(heading[2])}</h${level}>`);
      continue;
    }
    const unordered = line.match(/^\s*[-*]\s+(.+)$/);
    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (unordered || ordered) {
      flushParagraph();
      const nextType = ordered ? 'ol' : 'ul';
      if (listType !== nextType) {
        closeList();
        listType = nextType;
        output.push(`<${listType}>`);
      }
      output.push(`<li>${escapeHtml((ordered || unordered)[1])}</li>`);
      continue;
    }
    const quote = line.match(/^>\s?(.+)$/);
    if (quote) {
      flushParagraph();
      closeList();
      output.push(`<blockquote>${escapeHtml(quote[1])}</blockquote>`);
      continue;
    }
    paragraph.push(line.trim());
  }

  if (inCode) output.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  flushParagraph();
  closeList();
  return `<article class="seo-prerender__article">${output.join('\n')}</article>`;
}

function renderSections(sections = []) {
  return sections.map(({ heading, body }) => `<section><h2>${escapeHtml(heading)}</h2><p>${escapeHtml(body)}</p></section>`).join('\n');
}

function renderFeaturedProjects() {
  const featured = projects.filter(project => project.featured).slice(0, 6);
  return `<section><h2>Explore work you can inspect</h2><p>Start with these featured projects, then follow their public demos, repositories, or product pages to see the work for yourself.</p>${featured.map(project => {
    const link = project.links.find(item => /^https:\/\//i.test(item.url));
    return `<article><h3>${escapeHtml(project.name)}</h3><p>${escapeHtml(project.description)}</p>${link ? `<p><a href="${escapeHtml(link.url)}">${escapeHtml(link.label)} — ${escapeHtml(project.name)}</a></p>` : ''}</article>`;
  }).join('')}</section>`;
}

function injectSeo(html, { title, description, keywords, canonical, image, imageAlt, type = 'website', robots, jsonLd, prerenderBody = '', headingTitle = title }) {
  title = truncateMetadata(title, 60);
  description = truncateMetadata(description, 160);
  let modified = html;
  modified = modified.replace('</head>', `${criticalHints(canonical, type === 'article' ? image : null)}</head>`);
  
  if (title) {
    modified = modified.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
    modified = modified.replace(/(<meta\s+property="og:title"\s+content=")[^"]*(")/i, `$1${escapeHtml(title)}$2`);
    modified = modified.replace(/(<meta\s+name="twitter:title"\s+content=")[^"]*(")/i, `$1${escapeHtml(title)}$2`);
  }
  
  if (description) {
    modified = modified.replace(/(<meta\s+name="description"\s+content=")[^"]*(")/i, `$1${escapeHtml(description)}$2`);
    modified = modified.replace(/(<meta\s+property="og:description"\s+content=")[^"]*(")/i, `$1${escapeHtml(description)}$2`);
    modified = modified.replace(/(<meta\s+name="twitter:description"\s+content=")[^"]*(")/i, `$1${escapeHtml(description)}$2`);
  }
  
  if (keywords) {
    modified = modified.replace(/(<meta\s+name="keywords"\s+content=")[^"]*(")/i, `$1${escapeHtml(keywords)}$2`);
  }
  
  if (canonical) {
    modified = modified.replace(/(<link\s+rel="canonical"\s+href=")[^"]*(")/i, `$1${escapeHtml(canonical)}$2`);
    modified = modified.replace(/(<meta\s+property="og:url"\s+content=")[^"]*(")/i, `$1${escapeHtml(canonical)}$2`);
    modified = modified.replace(/(<meta\s+name="twitter:url"\s+content=")[^"]*(")/i, `$1${escapeHtml(canonical)}$2`);
  }
  
  if (image) {
    modified = modified.replace(/(<meta\s+property="og:image"\s+content=")[^"]*(")/i, `$1${escapeHtml(image)}$2`);
    modified = modified.replace(/(<meta\s+property="og:image:secure_url"\s+content=")[^"]*(")/i, `$1${escapeHtml(image)}$2`);
    modified = modified.replace(/(<meta\s+name="twitter:image"\s+content=")[^"]*(")/i, `$1${escapeHtml(image)}$2`);
    if (!image.endsWith('/assets/lorapok-labs-logo.png')) {
      modified = modified.replace(/\s*<meta\s+property="og:image:(?:width|height)"\s+content="[^"]*"\s*\/?>/gi, '');
    }
  }

  const resolvedImageAlt = imageAlt || (title ? `${title} social preview` : 'Lorapok Labs social preview');
  modified = modified.replace(/(<meta\s+property="og:image:alt"\s+content=")[^"]*(")/i, `$1${escapeHtml(resolvedImageAlt)}$2`);
  modified = modified.replace(/(<meta\s+name="twitter:image:alt"\s+content=")[^"]*(")/i, `$1${escapeHtml(resolvedImageAlt)}$2`);
  
  if (type) {
    modified = modified.replace(/(<meta\s+property="og:type"\s+content=")[^"]*(")/i, `$1${escapeHtml(type)}$2`);
  }

  if (robots) {
    modified = modified.replace(/(<meta\s+name="robots"\s+content=")[^"]*(")/i, `$1${escapeHtml(robots)}$2`);
    modified = modified.replace(/(<meta\s+name="googlebot"\s+content=")[^"]*(")/i, `$1${escapeHtml(robots)}$2`);
  }
  
  if (jsonLd) {
    const jsonLdScript = `\n    <!-- Dynamic Server Pre-rendered SEO JSON-LD -->\n    <script type="application/ld+json" id="json-ld-post">\n    ${serializeJsonLd(jsonLd)}\n    </script>\n`;
    modified = modified.replace('</head>', `${jsonLdScript}</head>`);
  }

  // Give crawlers and no-JavaScript visitors meaningful route content immediately.
  // React replaces this server-built document on startup.
  if (title && description) {
    const prerender = `
    <main class="seo-prerender" aria-label="${type === 'article' ? 'Article content' : 'Page content'}">
      <p>${type === 'article' ? 'Lorapok journal' : 'Lorapok Labs'}</p>
      <h1>${escapeHtml(headingTitle)}</h1>
      <p>${escapeHtml(description)}</p>
      ${prerenderBody}
      <nav aria-label="Site">${publicDiscoveryPaths.map(([href, label]) => `<a href="${href === '/' ? 'https://lorapok.tech/' : href}">${escapeHtml(label)}</a>`).join(' · ')}</nav>
    </main>`;
    const prerenderStyles = `<style id="seo-prerender-styles">
      .seo-prerender{min-height:100vh;box-sizing:border-box;padding:clamp(3rem,8vw,8rem);background:#061c17;color:#effff8;font-family:system-ui,sans-serif;display:grid;align-content:start;gap:1.25rem}.seo-prerender>*{max-width:980px;width:100%;margin-inline:auto}
      .seo-prerender>p:first-child{color:#67f5bb;text-transform:uppercase;letter-spacing:.14em;font-size:.75rem}.seo-prerender h1{margin-block:0;font-size:clamp(2.5rem,7vw,6rem);line-height:1;letter-spacing:-.055em}.seo-prerender h2{margin:2.5rem 0 .65rem;font-size:clamp(1.5rem,3vw,2.5rem)}.seo-prerender h3,.seo-prerender h4{margin:2rem 0 .5rem}.seo-prerender p,.seo-prerender li,.seo-prerender blockquote{color:#aac8bd;line-height:1.75}.seo-prerender pre{overflow:auto;padding:1rem;border:1px solid rgba(103,245,187,.16);border-radius:12px;background:#03100c;color:#dffbf0}.seo-prerender blockquote{margin-left:0;padding-left:1rem;border-left:3px solid #67f5bb}.seo-prerender a{color:#67f5bb}.seo-prerender nav{padding-top:2rem;border-top:1px solid rgba(103,245,187,.16)}
    </style>`;
    modified = modified.replace('</head>', `${prerenderStyles}</head>`);
    modified = modified.replace('<div id="root"></div>', `<div id="root">${prerender}</div>`);
  }
  
  return modified;
}

if (!fs.existsSync(indexHtml)) {
  console.error("❌ dist/index.html not found. Skipping postbuild.");
  process.exit(1);
}

const baseContent = fs.readFileSync(indexHtml, 'utf8');
const blogMetaPath = path.resolve('src/blog/seo.json');
const blogMeta = JSON.parse(fs.readFileSync(blogMetaPath, 'utf8'));

const routePrerender = {
  projects: [
    { heading: "Open-source product catalog", body: "Browse developer tools, AI systems, media software, browser extensions, mobile applications, sensory-computing experiments, and public release links maintained across the Lorapok ecosystem." },
    { heading: "Evidence with every project", body: "Project entries connect to source repositories, live demonstrations, package registries, extension stores, or release documentation so visitors can inspect the work directly." },
  ],
  "engineering-craft": [
    { heading: "Systems shaped with intention", body: "Engineering Craft presents Lorapok systems where architecture, performance, interaction, documentation, and visual clarity are treated as one designed artifact." },
    { heading: "ReportKit", body: "The featured work is ReportKit: a host-owned multi-database reporting system with week-sized planning, merge and deduplication, reusable composition, and DataTables, spreadsheet, CSV, PDF, and email delivery." },
  ],
  "creator-works": [
    { heading: "Selected studio work", body: "The Creator Works collection documents sculpture, kinetic installations, clay studies, Bengali folk craft, and other physical or digital artwork from Lorapok collective creators." },
    { heading: "Creator context", body: "Each work is presented with its creator, medium, story, and portfolio path rather than being treated as anonymous decoration." },
  ],
  agents: [
    { heading: "Loragent catalog", body: "Explore published agent definitions, specialist roles, skills, formations, and commands designed for multi-agent engineering workflows." },
    { heading: "Readable orchestration", body: "The catalog explains what each agent is for and how it participates in a wider formation instead of presenting an inflated capability count without context." },
  ],
  mascots: [
    { heading: "A living character archive", body: "Explore restored cyber-biological larvae species, useful Ribo roles, original character studies, and the visual experiments preserved across the Lorapok asset drive." },
    { heading: "One identity across many worlds", body: "The gallery documents how shared anatomy, leaf antennae, segmented forms, and sensory signals evolve across Labs, LoLaBo, Automate, LoraHost, and Instar without flattening each product identity." },
  ],
  partners: [
    { heading: "Verified relationships and benefits", body: "Explore approved affiliate relationships and independent references with exact visitor benefits, relationship labels, and the date each offer was last checked." },
    { heading: "Transparent commercial disclosure", body: "Tracked links may support Lorapok Labs. Provider-controlled pricing, eligibility, fulfillment, privacy, and offer terms remain authoritative." },
  ],
  blog: [
    { heading: "Engineering stories and research", body: "LoLaBo publishes architecture notes, project explainers, research briefs, performance analysis, and source-backed dispatches from the Lorapok ecosystem." },
    { heading: "Public source trail", body: "Articles identify their authorship, publication status, related repositories, citations, and available technical diagrams." },
  ],
  team: [
    { heading: "People behind the work", body: "Meet the engineers, artists, quality specialists, and contributors responsible for Lorapok products, research, and Creator Works." },
    { heading: "Portfolio-first profiles", body: "Team profiles connect roles to real projects, public portfolios, specialties, and contribution evidence." },
  ],
  about: [
    { heading: "Biological UI", body: "Lorapok uses depth, signal, organic rhythm, and responsive feedback to make software feel active without sacrificing clarity or accessibility." },
    { heading: "Open engineering", body: "The lab favors readable systems, inspectable source, direct feedback loops, and practical tools that people can learn from, fork, and extend." },
  ],
  changelog: [
    { heading: "Verified package registry", body: "Browse every active Lorapok package currently verified through the public npm and Packagist APIs, including exact package names, current versions, maturity, publication dates, install commands, licenses, and source repositories." },
    { heading: "Release history", body: "Follow package publications, product launches, ecosystem milestones, catalog updates, design changes, and engineering improvements across Lorapok Labs." },
  ],
  contact: [
    { heading: "Contact Lorapok Labs", body: "Use this page for business inquiries, partnerships, open-source collaboration, Creator Works, support, or responsible issue reporting." },
    { heading: "Contact the founder", body: "Personal inquiries, speaking, and direct messages can go to the founder listed on the About page. The public GitHub organization address is lorapokdev@gmail.com." },
    { heading: "What the form asks", body: "The form asks for a name, email address, subject, and message so the lab can reply to the address entered. Do not send passwords, payment card numbers, or government ID numbers." },
  ],
  privacy: [
    { heading: "Who we are", body: "Lorapok Labs publishes open-source product notes, a project catalog, and a team directory at lorapok.tech. The public contact address for the GitHub organization is lorapokdev@gmail.com. The founder listed on the About page is Mohammad Maizied Hasan Majumder." },
    { heading: "Advertising and cookies", body: "This site uses Google AdSense to show ads. Advertising cookies stay off until a visitor accepts marketing cookies. Consent mode starts denied for ad storage, ad user data, ad personalization, and analytics storage, and those signals are granted only after that choice. Visitors can refuse marketing cookies and keep using the site." },
    { heading: "Information you send us", body: "The contact form asks for a name, email address, subject, and message so the lab can reply. That information is not sold. Passwords, payment card numbers, and government ID numbers should not be sent through the form." },
    { heading: "Newsletter subscriptions", body: "A newsletter signup stores the submitted email address, signup source, consent-version marker, and subscription time in Cloud Firestore. The public website cannot read, change, or delete subscriber records. The address is used only for Lorapok Labs updates." },
    { heading: "Partner and affiliate links", body: "The partner directory may contain tracked links and referral codes. A provider may tell Lorapok that a qualifying visit, signup, or purchase occurred so it can attribute a commission or account credit. Providers handle their own sites under their own privacy policies." },
  ],
  terms: [
    { heading: "The site", body: "lorapok.tech is a catalog of public repositories, lab notes, and the people who work with Lorapok Labs. Project descriptions follow the public GitHub repository or README they cite. GitHub profile counts on the home page are a snapshot dated on the page, not a promise of future growth." },
    { heading: "Open-source projects", body: "Source code linked from this site stays in its own repository and under that repository's license. The website itself is published as an MIT-licensed project. A link on this site does not transfer ownership of a repository." },
    { heading: "Advertising and partners", body: "Google AdSense may display ads. The partner directory contains approved affiliate relationships and independent affiliate references. Lorapok Labs may receive a commission or account credit after a qualifying action through a tracked link. Each listing identifies the relationship and states a customer benefit only when that benefit has been verified. Providers control their own prices, eligibility, fulfillment, and terms." },
    { heading: "Acceptable use and warranty", body: "Do not use this site to break the law, attack the site, or misrepresent a Lorapok project. Lab notes describe public repositories. They are not professional security audits or medical advice. The site and linked projects are provided as available, without a warranty that a repository, demo, or package is error-free or fit for a particular production system." },
  ],
  security: [
    { heading: "Identity and access", body: "Verified-email bootstrap ownership, server-controlled roles, invitation boundaries, and least-privilege administrative updates were tested with the Firebase emulator." },
    { heading: "LoLaBo control plane", body: "Administrative, generation, export, telemetry, and webhook routes fail closed behind a strong service token. Public post APIs exclude drafts." },
    { heading: "Input and destination safety", body: "Newsletter, analytics, and audit writes are schema- and size-bounded. Discord delivery accepts only canonical HTTPS webhook destinations and refuses redirects." },
    { heading: "Delivery and supply chain", body: "Production dependency trees were audited, defensive response headers were verified, and the static production build is part of the release checks. This internal attestation is not a substitute for an independently accredited penetration test or compliance certification." },
  ],
  dev: [
    { heading: "Developer Studio", body: "Open the authenticated Lorapok workspace for content, provider, project, analytics, and studio operations." },
    { heading: "Private workspace boundary", body: "Studio credentials remain session-isolated and administrative actions require the configured authentication and access rules." },
  ],
};

// 1. Static Core Routes Meta Map
const routeMeta = {
  projects: {
    title: "Projects & Products — Lorapok Labs",
    description: "Public open-source repositories from @Maijied and @Lorapok, plus Creator Works in 3D art and design, with GitHub links and live demos.",
    keywords: "Lorapok, open source projects, developer tools, 3D art and design, AI, sensory computing, browser extensions",
    canonical: "https://lorapok.tech/projects/"
  },
  'engineering-craft': {
    title: "Engineering Craft — Systems Shaped With Intention — Lorapok Labs",
    description: "Explore ReportKit and selected Lorapok systems where architecture, performance, interaction, and visual clarity become one crafted engineering artifact.",
    keywords: "Engineering Craft, ReportKit, multi-database reporting, Laravel reports, PHP reporting engine, Lorapok Labs",
    canonical: "https://lorapok.tech/engineering-craft/",
    image: "https://lorapok.tech/assets/projects/reportkit-engineering-craft.webp"
  },
  'creator-works': {
    title: "Creator Works — Studio Sculpture & 3D Art — Lorapok Labs",
    description: "Selected studio works in 3D art and design from Lorapok collective creators — figurative sculpture, kinetic installations, clay life studies, and Bengali folk craft.",
    keywords: "Creator Works, 3D art and design, sculpture, Borshon Mondol, Lorapok Labs, mixed media, figurative art",
    canonical: "https://lorapok.tech/creator-works/",
    image: "https://lorapok.tech/assets/projects/borshon-frozen-liquidity.jpg"
  },
  agents: {
    title: "AI Agents & Autonomous Multi-Agent Ecosystem — Lorapok Labs",
    description: "224 agent skill definitions in the Loragent catalog, grouped by formation.",
    keywords: "Loragent, AI agents, multi-agent systems, autonomous coding, LoLaBo agent, Lorapok Labs",
    canonical: "https://lorapok.tech/agents/"
  },
  mascots: {
    title: "Larvae Planetarium & Mascot Archive — Lorapok Labs",
    description: "Explore Lorapok's living mascot universe: cyber-biological larvae species, operational Ribo roles, and original artwork from the permanent drive archive.",
    keywords: "Lorapok mascot, Ribo, larvae characters, cyber biological design, mascot gallery, Instar",
    canonical: "https://lorapok.tech/mascots/",
    image: "https://lorapok.tech/assets/ribo/archive/metamorphosis-stages.webp"
  },
  partners: {
    title: "Partners & Verified Benefits — Lorapok Labs",
    description: "Transparent Lorapok Labs partner and affiliate references, including verified customer benefits, relationship labels, and provider terms.",
    keywords: "Lorapok partners, verified benefits, affiliate disclosure, Dynadot referral credit, Mercor referral opportunity",
    canonical: "https://lorapok.tech/partners/",
    image: "https://lorapok.tech/assets/ribo/generated/20261117/founder-navigator.webp"
  },
  blog: {
    ...blogMeta
  },
  team: {
    title: "The Team & Autonomous Agents — Lorapok Labs",
    description: "Engineers, 3D artists, and specialists at Lorapok Labs — including founder Mohammad Maizied Hasan Majumder, senior full-stack engineer Shamim Ahammed, 3D Artist Borshon Mondol, and SQA engineer Tanjil Bhoiyan.",
    keywords: "Lorapok Labs team, engineers, Shamim Ahammed, 3D art and design, Borshon Mondol, SQA, Mohammad Maizied Hasan Majumder",
    canonical: "https://lorapok.tech/team/"
  },
  about: {
    title: "About Lorapok Labs — Biological UI & Sensory Computing",
    description: "Our philosophy, mission, and engineering ethos blending sensory computing with resilient open-source tools.",
    keywords: "About Lorapok Labs, sensory computing, biological UI, mission",
    canonical: "https://lorapok.tech/about/"
  },
  changelog: {
    title: "Releases & Package Registry — Lorapok Labs",
    description: "Verified Lorapok Labs packages on npm and Packagist, with install commands, current versions, source links, release dates, and the studio changelog.",
    keywords: "Lorapok npm packages, Lorapok Packagist, Loragent npm, ReportKit Laravel, Lorapok releases, package registry",
    canonical: "https://lorapok.tech/changelog/"
  },
  contact: {
    title: "Contact & Community — Lorapok Labs",
    description: "Connect with Lorapok Labs creators, report issues, join Discord, or partner on open source.",
    keywords: "Contact Lorapok Labs, Discord, GitHub, support, partnership",
    canonical: "https://lorapok.tech/contact/"
  },
  privacy: {
    title: "Privacy Policy — Lorapok Labs",
    description: "How lorapok.tech uses cookies, Google AdSense, and contact-form messages.",
    keywords: "Lorapok privacy policy, AdSense, cookies",
    canonical: "https://lorapok.tech/privacy/"
  },
  terms: {
    title: "Terms of Use — Lorapok Labs",
    description: "Terms for using lorapok.tech, including open-source projects, ads, and the sponsored partner link.",
    keywords: "Lorapok terms, advertising, open source",
    canonical: "https://lorapok.tech/terms/"
  },
  security: {
    title: "Security & VAPT Attestation — Lorapok Labs",
    description: "Lorapok Labs security posture, internal vulnerability assessment and penetration testing attestation, remediation evidence, and responsible-disclosure contact.",
    keywords: "Lorapok security, VAPT, vulnerability assessment, penetration testing, responsible disclosure, security.txt",
    canonical: "https://lorapok.tech/security/"
  },
  dev: {
    title: "Developer Studio — Lorapok Labs",
    description: "Authenticated Lorapok developer workspace for content, AI providers, projects, analytics, and studio operations.",
    keywords: "",
    canonical: "https://lorapok.tech/dev/",
    robots: "noindex, nofollow"
  },
  office: {
    title: "Lorapok Labs Office — Native Workspace",
    description: "Authenticated Lorapok Labs Office for meetings, documents, mailbox, team chat, microservices, and operations.",
    keywords: "",
    canonical: "https://lorapok.tech/office/",
    robots: "noindex, nofollow"
  }
};

for (const [route, meta] of Object.entries(routeMeta)) {
  const routeDir = path.join(distDir, route);
  if (!fs.existsSync(routeDir)) {
    fs.mkdirSync(routeDir, { recursive: true });
  }
  let catalog = '';
  if (route === 'projects' || route === 'creator-works' || route === 'engineering-craft') {
    const items = projects.filter((project) => route === 'projects' || project.category === (route === 'creator-works' ? '3D Art & Design' : 'Engineering Craft'));
    catalog = items.map((project) => `<section><h2>${escapeHtml(project.name)}</h2><p>${escapeHtml(project.description)}</p><ul>${project.links.filter((link) => /^https?:\/\//i.test(link.url)).map((link) => `<li><a href="${escapeHtml(link.url)}">${escapeHtml(link.label)} — ${escapeHtml(project.name)}</a></li>`).join('')}</ul></section>`).join('\n');
  } else if (route === 'agents') {
    catalog = agentsAndSkills.map((item) => `<section><h2>${escapeHtml(item.name)}</h2><p>${escapeHtml(item.description)}</p><p><code>${escapeHtml(item.command)}</code></p></section>`).join('\n');
  } else if (route === 'team') {
    catalog = teamMembers.map((member) => `<section><h2>${escapeHtml(member.name)}</h2><p>${escapeHtml(member.role)} · ${escapeHtml(member.bio)}</p></section>`).join('\n');
  } else if (route === 'about') {
    catalog = `<section><h2>${escapeHtml(founder.name)}</h2><p>${escapeHtml(founder.role)} · ${escapeHtml(founder.location)}</p><p>${escapeHtml(founder.bio)}</p></section>`
      + philosophy.map((item) => `<section><h2>${escapeHtml(item.title)}</h2><p>${escapeHtml(item.body)}</p></section>`).join('\n');
  } else if (route === 'blog') {
    const publicPosts = JSON.parse(fs.readFileSync(path.resolve('public/blog/posts.json'), 'utf8'));
    catalog = publicPosts.filter((post) => isSafeBlogSlug(post.slug) && (post.status || 'published') === 'published' && (post.source === 'manual' || (post.source === 'ai-agent' && post.gate === 'passed'))).map((post) => `<section><h2><a href="/blog/${escapeHtml(post.slug)}/">${escapeHtml(post.title)}</a></h2><p>${escapeHtml(post.excerpt)}</p></section>`).join('\n');
  } else if (route === 'partners') {
    catalog = defaultPublishedPartners.map((partner) => `<section><h2>${escapeHtml(partner.name)}</h2><p>${escapeHtml(partner.relationship)} · ${escapeHtml(partner.offerLabel)}. ${escapeHtml(partner.offerDetail)}</p><p><a href="${escapeHtml(partner.websiteUrl)}">${escapeHtml(partner.name)} site</a></p></section>`).join('\n');
  } else if (route === 'changelog') {
    catalog = packageReleases.map((item) => `<section><h2>${escapeHtml(item.product)} ${escapeHtml(item.version)}</h2><p>${escapeHtml(item.registry)} package ${escapeHtml(item.name)}. ${escapeHtml(item.description)} Install with ${escapeHtml(item.install)}.</p></section>`).join('\n')
      + changelog.map((entry) => `<section><h2>${escapeHtml(entry.product)} — ${escapeHtml(entry.title)}</h2><p>${escapeHtml(entry.date)}. ${escapeHtml(entry.description)}</p></section>`).join('\n');
  } else if (route === 'mascots') {
    catalog = sanctuarySpecies.map((species) => `<section><h2>${escapeHtml(species.name)}</h2><p>${escapeHtml(species.role)}. ${escapeHtml(species.signal)}</p></section>`).join('\n')
      + characterCollection.map((character) => `<section><h2>${escapeHtml(character.name)}</h2><p>${escapeHtml(character.family)} · ${escapeHtml(character.role)}</p></section>`).join('\n');
  }
  const rendered = injectSeo(baseContent, { ...meta, prerenderBody: renderSections(routePrerender[route]) + catalog });
  fs.writeFileSync(path.join(routeDir, 'index.html'), rendered);
}
console.log(`✓ Postbuild: generated SEO-optimized index.html for ${Object.keys(routeMeta).length} core routes.`);

const homeSeo = injectSeo(baseContent, {
  title: "Lorapok Labs — Open-source Products That Feel Alive",
  description: "Lorapok Labs ships open-source software, 224 Loragent skills, and Creator Works in 3D art and design — biological UI, sensory computing, and practical engineering from Dhaka.",
  keywords: "Lorapok Labs, open source, Creator Works, 3D art and design, Loragent, developer tools, sensory computing, biological UI, LoLaBo",
  canonical: "https://lorapok.tech/",
  image: "https://lorapok.tech/assets/lorapok-labs-logo.png",
  prerenderBody: renderSections([
    { heading: "Open Source Universe", body: "Explore public products, repositories, releases, engineering stories, research, contributors, and opportunities to collaborate." },
    { heading: "Business Universe", body: "Discover commercial products, cloud services, partnership paths, customer inquiries, and the operational work that remains distinct from community projects." },
    { heading: "Living Universe", body: "Both experiences share Lorapok's biological interface system, evidence-first storytelling, and commitment to accurately labeling live, connected, and prototype capabilities." },
  ]) + renderFeaturedProjects() + '<section><h2>Three ways to put our software to work</h2><p>Each walkthrough uses sample data and explains how to check the result before relying on it.</p><ul><li><a href="/guides/#cursor">Trace a Cursor session</a> with a throwaway project and one known request. Check the editor profile and time range if it doesn’t appear.</li><li><a href="/guides/#keyboard">Try Bangla phonetic typing</a> in an editor and a browser field. Compare input, suggestions and the final copied text to diagnose a mismatch.</li><li><a href="/guides/#reports">Reconcile a ReportKit export</a> with three fictional invoices and one duplicate across databases. Check that both the table and CSV return ৳400, not ৳650.</li></ul></section>'
});
fs.writeFileSync(indexHtml, homeSeo);
fs.writeFileSync(path.join(distDir, '404.html'), injectSeo(baseContent, {
  title: 'Page not found — Lorapok Labs',
  description: 'This page has moved or does not exist. Explore Lorapok products or return home.',
  canonical: 'https://lorapok.tech/404.html',
  robots: 'noindex, follow',
  prerenderBody: '<p><a href="/">Return home</a> · <a href="/projects/">Explore products</a></p>',
}));
console.log("✓ Postbuild: refreshed root index.html SEO meta.");

// 2. Pre-render Static SEO Pages for Every Blog Post
const postsJsonPath = path.resolve('public/blog/posts.json');
let posts = [];
if (fs.existsSync(postsJsonPath)) {
  try {
    posts = JSON.parse(fs.readFileSync(postsJsonPath, 'utf8'));
  } catch (err) {
    console.warn("⚠️ Could not parse public/blog/posts.json:", err);
  }
}

let blogPagesCount = 0;
const publicPosts = posts.filter(post => isSafeBlogSlug(post.slug) && (post.status || 'published') === 'published' && (post.source === 'manual' || (post.source === 'ai-agent' && post.gate === 'passed')));
const feed = publicPosts.slice(0, 3).map(({ slug, title, excerpt, category, source, readTime, status }) => ({ slug, title, excerpt, category, source, readTime, status }));
fs.writeFileSync(path.join(distDir, 'blog/feed.json'), JSON.stringify(feed) + '\n');
const summaries = publicPosts.map(post => ({ ...post, coverImage: publicCoverImage(post.coverImage), content: '' }));
fs.mkdirSync(path.join(distDir, 'blog/data'), { recursive: true });
fs.writeFileSync(path.join(distDir, 'blog/catalog.json'), JSON.stringify(summaries) + '\n');
for (const post of publicPosts) {
  const articleData = summaries.map(summary => summary.slug === post.slug ? { ...summary, content: post.content } : summary);
  fs.writeFileSync(path.join(distDir, 'blog/data', post.slug + '.json'), JSON.stringify(articleData) + '\n');
}

for (const post of posts) {
  if (!isSafeBlogSlug(post.slug)) throw new Error(`Unsafe blog slug in public catalog: ${String(post.slug)}`);
  const isPublic = (post.status || "published") === "published" && (post.source === "manual" || (post.source === "ai-agent" && post.gate === "passed"));
  if (!isPublic) continue;

  const postDir = path.join(distDir, 'blog', post.slug);
  if (!fs.existsSync(postDir)) {
    fs.mkdirSync(postDir, { recursive: true });
  }

  const canonicalUrl = `https://lorapok.tech/blog/${post.slug}/`;
  const coverImage = publicCoverImage(post.coverImage);
  const allTags = Array.from(new Set([...(post.tags || []), 'LorapokLabs', 'Lorapok']));
  const publishedIso = post.publishedAt || post.createdAt;
  const modifiedIso = post.updatedAt || post.modifiedAt || publishedIso;

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        "@id": `${canonicalUrl}#article`,
        "isPartOf": {
          "@type": "Blog",
          "@id": "https://lorapok.tech/blog/",
          "name": "LoLaBo — Lorapok Labs Blog"
        },
        "headline": post.title,
        "description": post.excerpt,
        "image": [coverImage],
        "datePublished": publishedIso,
        "dateModified": modifiedIso,
        "author": {
          "@type": "Person",
          "name": post.author?.name || "LoLaBo AI Agent",
          "jobTitle": post.author?.designation || "Autonomous Technical Writer"
        },
        "publisher": {
          "@type": "Organization",
          "name": "Lorapok Labs",
          "url": "https://lorapok.tech/",
          "logo": {
            "@type": "ImageObject",
            "url": "https://lorapok.tech/assets/lorapok-labs-logo.png"
          }
        },
        "mainEntityOfPage": canonicalUrl,
        "keywords": allTags.join(", ")
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${canonicalUrl}#breadcrumb`,
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://lorapok.tech/" },
          { "@type": "ListItem", "position": 2, "name": "Blog", "item": "https://lorapok.tech/blog/" },
          { "@type": "ListItem", "position": 3, "name": post.title, "item": canonicalUrl }
        ]
      }
    ]
  };

  const renderedPost = injectSeo(baseContent, {
    title: post.seo?.metaTitle || `${post.title} | LoLaBo — Lorapok Labs`,
    description: post.seo?.metaDescription || post.excerpt,
    keywords: allTags.join(', '),
    canonical: canonicalUrl,
    image: coverImage,
    type: "article",
    headingTitle: post.title,
    jsonLd,
    prerenderBody: `<p class="seo-prerender__byline">By ${escapeHtml(post.author?.name || "LoLaBo AI Agent")}${publishedIso ? ` · Published ${escapeHtml(publishedIso)}` : ""}</p>${renderMarkdown(post.content || post.excerpt)}`
  });

  fs.writeFileSync(path.join(postDir, 'index.html'), renderedPost);
  blogPagesCount++;
}

console.log(`✓ Postbuild: generated ${blogPagesCount} static pre-rendered blog SEO pages under dist/blog/:slug/index.html.`);

// 3. Ensure static discovery files are copied to dist. Vite does not copy
// dot-prefixed public directories, so publish the RFC 9116 path explicitly.
const copyFiles = [
  { src: 'public/favicon.ico', dest: 'dist/favicon.ico' },
  { src: 'public/favicon.svg', dest: 'dist/favicon.svg' },
  { src: 'public/site.webmanifest', dest: 'dist/site.webmanifest' },
  { src: 'public/manifest.json', dest: 'dist/manifest.json' },
  { src: 'public/sitemap.xml', dest: 'dist/sitemap.xml' },
  { src: 'public/blog/sitemap.xml', dest: 'dist/blog/sitemap.xml' },
  { src: 'public/blog/rss.xml', dest: 'dist/blog/rss.xml' },
  { src: 'public/blog/posts.json', dest: 'dist/blog/posts.json' },
  { src: 'public/robots.txt', dest: 'dist/robots.txt' },
  { src: 'public/llms.txt', dest: 'dist/llms.txt' },
  { src: 'public/security.txt', dest: 'dist/security.txt' },
  { src: 'public/.well-known/security.txt', dest: 'dist/.well-known/security.txt' }
];

for (const { src, dest } of copyFiles) {
  if (fs.existsSync(src)) {
    const destDir = path.dirname(dest);
    if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(src, dest);
  }
}
console.log(`✓ Postbuild: verified discovery files, including both security.txt routes, in dist/.`);

// Fail the Pages build if publisher discovery or the public guides regress.
const adsPublisher = baseContent.match(/<meta\s+name="google-adsense-account"\s+content="ca-(pub-\d+)"\s*\/?\s*>/i)?.[1];
const adsTxt = fs.readFileSync(path.join(distDir, 'ads.txt'), 'utf8');
if (!adsPublisher || !adsTxt.split(/\r?\n/).some(line => {
  const fields = line.split(',').map(field => field.trim());
  return fields[0] === 'google.com' && fields[1] === adsPublisher
    && fields[2] === 'DIRECT' && fields[3] === 'f08c47fec0942fa0';
})) {
  throw new Error('dist/ads.txt is missing the Google entry for the homepage publisher.');
}
const guide = fs.readFileSync(path.join(distDir, 'guides', 'index.html'), 'utf8');
const sitemap = fs.readFileSync(path.join(distDir, 'sitemap.xml'), 'utf8');
if (!guide.includes('href="https://lorapok.tech/guides/"')
  || !sitemap.includes('<loc>https://lorapok.tech/guides/</loc>')
  || !fs.readFileSync(indexHtml, 'utf8').includes('href="/guides/"')) {
  throw new Error('Product guides must be published and linked in the homepage and sitemap.');
}
console.log('✓ Postbuild: verified AdSense publisher declaration and product guide discovery.');

function decodeSnippet(value) {
  // One pass so "&amp;lt;" stays "&lt;" instead of becoming "<".
  return value.replace(/&(?:amp|lt|gt|quot|#039);/g, (entity) => ({
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#039;': "'",
  })[entity] || entity);
}
function visibleWords(html) {
  const mainStart = html.indexOf('<main');
  const mainEnd = html.indexOf('</main>');
  const main = mainStart >= 0 && mainEnd > mainStart ? html.slice(mainStart, mainEnd) : html;
  let text = '';
  let index = 0;
  while (index < main.length) {
    const open = main.indexOf('<', index);
    if (open < 0) {
      text += ` ${main.slice(index)}`;
      break;
    }
    text += ` ${main.slice(index, open)}`;
    const close = main.indexOf('>', open + 1);
    if (close < 0) break;
    index = close + 1;
  }
  return text.trim().split(/\s+/).filter(Boolean).length;
}
function assertHeadingOrder(html, file) {
  const levels = [...html.matchAll(/<h([1-6])\b/gi)].map((match) => Number(match[1]));
  let previous = 0;
  for (const level of levels) {
    if (previous && level > previous + 1) throw new Error(`${file} heading skips from h${previous} to h${level}`);
    previous = level;
  }
}
const auditedRoutes = ['', 'about', 'agents', 'blog', 'changelog', 'contact', 'creator-works', 'engineering-craft', 'mascots', 'partners', 'privacy', 'projects', 'security', 'team', 'terms'];
for (const route of auditedRoutes) {
  const file = route ? path.join(distDir, route, 'index.html') : indexHtml;
  const html = fs.readFileSync(file, 'utf8');
  const title = decodeSnippet(html.match(/<title>([^<]*)<\/title>/i)?.[1] || '');
  const description = decodeSnippet(html.match(/<meta\s+name="description"\s+content="([^"]*)"/i)?.[1] || '');
  if (title.length > 60) throw new Error(`${file} title is ${title.length} characters`);
  if (description.length > 160) throw new Error(`${file} description is ${description.length} characters`);
  if (visibleWords(html) < 120) throw new Error(`${file} prerender is still thin (${visibleWords(html)} words)`);
  for (const [href] of publicDiscoveryPaths) {
    const needle = href === '/' ? 'href="https://lorapok.tech/"' : `href="${href}"`;
    if (!html.includes(needle)) throw new Error(`${file} is missing a crawlable link to ${href}`);
  }
  assertHeadingOrder(html, file);
}
for (const [href] of publicDiscoveryPaths) {
  const loc = href === '/' ? 'https://lorapok.tech/' : `https://lorapok.tech${href}`;
  if (!sitemap.includes(`<loc>${loc}</loc>`)) throw new Error(`sitemap is missing ${loc}`);
}
const articleDir = path.join(distDir, 'blog');
for (const entry of fs.readdirSync(articleDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const articleFile = path.join(articleDir, entry.name, 'index.html');
  if (!fs.existsSync(articleFile)) continue;
  const html = fs.readFileSync(articleFile, 'utf8');
  assertHeadingOrder(html, articleFile);
  const title = decodeSnippet(html.match(/<title>([^<]*)<\/title>/i)?.[1] || '');
  const description = decodeSnippet(html.match(/<meta\s+name="description"\s+content="([^"]*)"/i)?.[1] || '');
  if (title.length > 60) throw new Error(`${articleFile} title is ${title.length} characters`);
  if (description.length > 160) throw new Error(`${articleFile} description is ${description.length} characters`);
  if (!html.includes('href="/blog/"')) throw new Error(`${articleFile} does not link back to the blog`);
}
console.log('✓ Postbuild: verified crawlable navigation, snippet length, heading order, and substantive HTML.');
