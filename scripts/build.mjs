import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destination = path.join(root, '_site');
const pages = [
  'index.html', 'projects.html', 'mairea.html', 'eames.html', 'farnsworth.html',
  'tugendhat.html', 'services.html', 'studio.html', 'contacts.html',
  'success.html', 'credits.html', '404.html',
];
const excludedFromIndex = new Set(['success.html', '404.html']);
const allowedAssetExtensions = new Set([
  '.css', '.js', '.mjs', '.json', '.svg', '.png', '.jpg', '.jpeg', '.webp',
  '.avif', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.txt', '.md',
]);

function productionUrl(input) {
  if (!input) return null;
  let url;
  try { url = new URL(input); } catch { throw new Error('SITE_URL must be an absolute HTTPS URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('SITE_URL must be an HTTPS URL without credentials, a query or a fragment.');
  }
  if (/\.(?:html?|xml|txt)$/i.test(url.pathname)) {
    throw new Error('SITE_URL must name the site directory, not an individual file.');
  }
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/`;
  return url;
}

function escapeAttribute(value) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function attribute(tag, name) {
  return tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1];
}

function rewrite404References(html, siteUrl) {
  // A <base> changes fragment links too: #main would incorrectly leave the 404.
  // Prefix resources/navigation at build time and preserve local fragments.
  const prefix = value => {
    if (/^(?:#|\/|[a-z][a-z0-9+.-]*:)/i.test(value)) return value;
    const url = new URL(value.replaceAll('&amp;', '&'), siteUrl);
    return escapeAttribute(`${url.pathname}${url.search}${url.hash}`);
  };
  return html.replace(/<(?:a|link|script|img|source)\b[^>]*>/gi, tag =>
    tag.replace(/\s(href|src|srcset)\s*=\s*(["'])(.*?)\2/gi, (_, name, quote, value) => {
      const rewritten = name.toLowerCase() === 'srcset'
        ? value.split(',').map(candidate => {
          const [url, ...descriptor] = candidate.trim().split(/\s+/);
          return [prefix(url), ...descriptor].join(' ');
        }).join(', ')
        : prefix(value);
      return ` ${name}=${quote}${rewritten}${quote}`;
    })
  );
}

function rewriteMetadata(html, file, siteUrl) {
  let imagePath = 'assets/social/og.png';
  html = html.replace(/<meta\b[^>]*>/gi, (tag) => {
    const key = (attribute(tag, 'property') ?? attribute(tag, 'name') ?? '').toLowerCase();
    if (key === 'og:image') imagePath = attribute(tag, 'content') ?? imagePath;
    if (['og:url', 'og:image', 'twitter:image', 'robots'].includes(key)) return '';
    return tag;
  });
  html = html.replace(/<link\b[^>]*>/gi, (tag) => attribute(tag, 'rel')?.toLowerCase() === 'canonical' ? '' : tag);
  const entries = [];
  if (siteUrl) {
    const canonical = new URL(file === 'index.html' ? './' : file, siteUrl).href;
    const image = new URL(imagePath, siteUrl).href;
    entries.push(`<link rel="canonical" href="${escapeAttribute(canonical)}">`);
    entries.push(`<meta property="og:url" content="${escapeAttribute(canonical)}">`);
    entries.push(`<meta property="og:image" content="${escapeAttribute(image)}">`);
    entries.push(`<meta name="twitter:image" content="${escapeAttribute(image)}">`);
    if (excludedFromIndex.has(file)) entries.push('<meta name="robots" content="noindex, follow">');
  } else {
    // A preview never pretends that an unchosen account/domain is the production site.
    entries.push('<meta name="robots" content="noindex, nofollow">');
    entries.push(`<meta property="og:image" content="${escapeAttribute(imagePath)}">`);
  }
  if (!/<\/head>/i.test(html)) throw new Error(`Missing </head> in ${file}.`);
  if (siteUrl && file === '404.html') {
    // Pages serves this document at arbitrary nested paths; keep its local skip link.
    html = rewrite404References(html, siteUrl);
  }
  return html.replace(/<\/head>/i, `  ${entries.join('\n  ')}\n</head>`);
}

async function copyAssets(source, target) {
  await mkdir(target, { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    if (entry.isSymbolicLink()) throw new Error(`Refusing to publish an asset symlink: ${entry.name}`);
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) await copyAssets(from, to);
    else if (allowedAssetExtensions.has(path.extname(entry.name).toLowerCase())) await copyFile(from, to);
    else throw new Error(`Asset is not on the public allowlist: ${path.relative(root, from)}`);
  }
}

const siteUrl = productionUrl(process.env.SITE_URL?.trim());
// Validate the full input before replacing an earlier, valid build.
await Promise.all(pages.map(async (file) => {
  if (!(await stat(path.join(root, file))).isFile()) throw new Error(`Missing page: ${file}`);
}));
await rm(destination, { recursive: true, force: true });
await mkdir(destination, { recursive: true });
for (const file of pages) {
  const html = await readFile(path.join(root, file), 'utf8');
  await writeFile(path.join(destination, file), rewriteMetadata(html, file, siteUrl));
}
await copyAssets(path.join(root, 'assets'), path.join(destination, 'assets'));
await writeFile(path.join(destination, '.nojekyll'), '');

const urls = siteUrl ? pages.filter((file) => !excludedFromIndex.has(file)).map((file) =>
  `  <url><loc>${escapeAttribute(new URL(file === 'index.html' ? './' : file, siteUrl).href)}</loc></url>`
) : [];
await writeFile(path.join(destination, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
await writeFile(path.join(destination, 'robots.txt'), siteUrl
  ? `User-agent: *\nAllow: /\nSitemap: ${new URL('sitemap.xml', siteUrl).href}\n`
  : 'User-agent: *\nDisallow: /\n# Local preview. Set SITE_URL to generate production metadata.\n');

console.log(`Built ${pages.length} pages into _site (${siteUrl ? `production: ${siteUrl.href}` : 'local preview; SITE_URL not set'}).`);
