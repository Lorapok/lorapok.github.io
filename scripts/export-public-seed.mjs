import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');

async function readPublicData(file) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
}

function slugify(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';
}

const [{ projects, founder, philosophy }, { teamMembers }, { defaultPublishedPartners }, { changelog }, { packageReleases }, { commerceCatalogSeed }] = await Promise.all([
  readPublicData('src/data/lorapok.ts'),
  readPublicData('src/data/team.ts'),
  readPublicData('src/data/partners.ts'),
  readPublicData('src/data/changelog.ts'),
  readPublicData('src/data/packageReleases.ts'),
  readPublicData('src/data/commerceCatalog.ts'),
]);

const posts = JSON.parse(fs.readFileSync(path.join(root, 'public/blog/posts.json'), 'utf8'))
  .filter((post) => (post.status || 'published') === 'published' && (post.source === 'manual' || (post.source === 'ai-agent' && post.gate === 'passed')));

const seen = new Set();
const projectRows = projects.map((project) => {
  let id = slugify(project.name);
  while (seen.has(id)) id = `${id}-${seen.size}`;
  seen.add(id);
  return { ...project, id };
});

const seed = {
  pages: [
    { id: 'about', slug: 'about', title: 'About', founder, philosophy },
  ],
  projects: projectRows,
  posts,
  team: teamMembers,
  partners: defaultPublishedPartners,
  changelog,
  packages: packageReleases,
  commerce: commerceCatalogSeed,
  news: [
    { id: 'office', tag: 'OFFICE', text: 'Lorapok Office now includes Parasito Teams & Discord conferencing, Office Documents, and Microservice Gateway', href: '/office/', external: false, sortOrder: 1 },
    { id: 'business', tag: 'BUSINESS', text: 'LoraHost NVMe hosting and domains are listed with current launch pricing', href: '/#offers', external: false, sortOrder: 2 },
    { id: 'research', tag: 'RESEARCH', text: 'LoLaBo publishes systems engineering dispatches from the Office', href: '/blog/', external: false, sortOrder: 3 },
  ],
};

const out = path.join(root, 'api/seed/public.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(seed));
console.log(out);
