import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argumentsList = process.argv.slice(2);
if (argumentsList.length && (argumentsList.length !== 2 || argumentsList[0] !== '--dir' || !argumentsList[1])) {
  throw new Error('Usage: node scripts/check.mjs [--dir <site-directory>]');
}
const root = path.resolve(projectRoot, argumentsList[1] ?? '.');
const pages = [
  'index.html', 'projects.html', 'mairea.html', 'eames.html', 'farnsworth.html',
  'tugendhat.html', 'services.html', 'studio.html', 'contacts.html',
  'success.html', 'credits.html', '404.html',
];
const errors = [];
const titles = new Set();
const descriptions = new Set();
const urlBase = new URL('https://static-check.invalid/kontur-architecture/');
const sourceFiles = [];
const htmlCache = new Map();
let deployed404Prefix = null;

function record(condition, message) { if (!condition) errors.push(message); }
function attribute(tag, name) { return tag.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1]; }
function meta(html, key) {
  return [...html.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => tag).find((tag) =>
    (attribute(tag, 'name') ?? attribute(tag, 'property'))?.toLowerCase() === key
  );
}

async function inspectReference(reference, page, label) {
  if (!reference || /^(https?:|mailto:|tel:)/i.test(reference)) return;
  // Only the built 404 needs deployment-prefixed paths: Pages serves it at any
  // missing pathname. Its local #main stays local, without a document-wide base.
  const is404Resource = page === '404.html' && deployed404Prefix && reference.startsWith(deployed404Prefix);
  record(!reference.startsWith('/') || is404Resource, `${page}: ${label} must be relative: ${reference}`);
  record(!/^(javascript:|data:|file:|blob:)/i.test(reference), `${page}: unexpected ${label}: ${reference.slice(0, 70)}`);
  if ((reference.startsWith('/') && !is404Resource) || /^(javascript:|data:|file:|blob:)/i.test(reference)) return;
  const localReference = is404Resource ? reference.slice(deployed404Prefix.length) : reference;
  let url;
  try { url = new URL(localReference.replaceAll('&amp;', '&'), new URL(page, urlBase)); }
  catch { errors.push(`${page}: malformed ${label}: ${reference}`); return; }
  if (url.origin !== urlBase.origin || !url.pathname.startsWith(urlBase.pathname)) {
    errors.push(`${page}: path escapes the project: ${reference}`);
    return;
  }
  const local = decodeURIComponent(url.pathname.slice(urlBase.pathname.length));
  const target = path.resolve(root, local || 'index.html');
  record(target.startsWith(`${root}${path.sep}`), `${page}: path escapes the project: ${reference}`);
  if (!target.startsWith(`${root}${path.sep}`)) return;
  try {
    record((await stat(target)).isFile(), `${page}: not a file: ${reference}`);
    if (url.hash && target.endsWith('.html')) {
      let html = htmlCache.get(target);
      if (html === undefined) { html = await readFile(target, 'utf8'); htmlCache.set(target, html); }
      const ids = [...html.matchAll(/<[a-z][^>]*>/gi)].map(([tag]) => attribute(tag, 'id')).filter(Boolean);
      const id = decodeURIComponent(url.hash.slice(1));
      record(ids.includes(id), `${page}: missing anchor: ${reference}`);
    }
  } catch { errors.push(`${page}: missing or invalid ${label}: ${reference}`); }
}

function inspectRuntimeOrigin(reference, page, label) {
  record(!/^(?:https?:)?\/\//i.test(reference), `${page}: external runtime ${label} is not allowed: ${reference}`);
}

for (const page of pages) {
  let html;
  try { html = await readFile(path.join(root, page), 'utf8'); }
  catch { errors.push(`Missing page: ${page}`); continue; }
  htmlCache.set(path.join(root, page), html);
  if (page === '404.html') {
    const canonical = [...html.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => tag).find(tag => attribute(tag, 'rel') === 'canonical');
    const href = attribute(canonical ?? '', 'href');
    if (href && /^https:\/\//.test(href)) deployed404Prefix = new URL(href).pathname.replace(/[^/]*$/, '');
  }
  sourceFiles.push([page, html]);
  record(/<!doctype html>/i.test(html), `${page}: missing HTML5 doctype`);
  record(/<html\b[^>]*\blang=["']ru["']/i.test(html), `${page}: lang="ru" is required`);
  record((html.match(/<h1\b/gi) ?? []).length === 1, `${page}: expected exactly one h1`);
  record(/<main\b/i.test(html), `${page}: missing main landmark`);
  record(Boolean(meta(html, 'viewport')), `${page}: missing viewport metadata`);
  const title = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1].trim();
  record(Boolean(title) && !titles.has(title), `${page}: missing or duplicate title`); titles.add(title);
  const description = attribute(meta(html, 'description') ?? '', 'content');
  record(Boolean(description) && !descriptions.has(description), `${page}: missing or duplicate description`); descriptions.add(description);
  for (const key of ['og:title', 'og:description', 'og:type', 'og:image']) record(Boolean(meta(html, key)), `${page}: missing ${key}`);
  record(/<link\b[^>]*rel=["']icon["']/i.test(html), `${page}: missing favicon`);
  const ids = [...html.matchAll(/<[a-z][^>]*>/gi)].map(([tag]) => attribute(tag, 'id')).filter(Boolean);
  record(new Set(ids).size === ids.length, `${page}: duplicate id`);
  for (const [tag] of html.matchAll(/<(?:a|link|script|img|source)\b[^>]*>/gi)) {
    const href = attribute(tag, 'href');
    const src = attribute(tag, 'src');
    if (/^<link\b/i.test(tag) && /\b(?:stylesheet|preload|modulepreload)\b/i.test(attribute(tag, 'rel') ?? '') && href) inspectRuntimeOrigin(href, page, 'link');
    if (href) await inspectReference(href, page, 'href');
    if (src) {
      inspectRuntimeOrigin(src, page, 'src');
      await inspectReference(src, page, 'src');
    }
    for (const name of ['srcset', 'imagesrcset']) {
      const candidates = attribute(tag, name);
      if (candidates) for (const candidate of candidates.split(',')) {
        const resource = candidate.trim().split(/\s+/)[0];
        inspectRuntimeOrigin(resource, page, name);
        await inspectReference(resource, page, name);
      }
    }
    if (/^<img\b/i.test(tag)) {
      record(attribute(tag, 'alt') !== undefined, `${page}: image is missing alt text`);
      record(Boolean(attribute(tag, 'width')) && Boolean(attribute(tag, 'height')), `${page}: image is missing intrinsic dimensions`);
    }
  }
  record(!/\b(?:action|formaction)\s*=\s*["']https?:/i.test(html), `${page}: demo form cannot have an external action`);
}

async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(file);
    else if (/\.(css|js|mjs)$/.test(entry.name)) sourceFiles.push([path.relative(root, file), await readFile(file, 'utf8')]);
  }
}
await walk(path.join(root, 'assets'));
for (const [file, text] of sourceFiles) {
  record(!/(?:AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/.test(text), `${file}: possible secret`);
  if (file.endsWith('.css')) {
    for (const [, value] of text.matchAll(/url\(\s*["']?([^\s"')]+)["']?\s*\)/gi)) {
      inspectRuntimeOrigin(value, file, 'CSS URL');
      await inspectReference(value, file, 'CSS URL');
    }
  }
  if (/\.(?:js|mjs)$/.test(file)) {
    record(!/\b(?:localStorage|sessionStorage)\s*\.(?:setItem|removeItem|clear)\s*\(/.test(text), `${file}: this demo must not persist personal form data (review unexpected storage writes)`);
    record(!/\b(?:fetch|XMLHttpRequest|sendBeacon)\s*\(/.test(text), `${file}: this static demo should not send runtime network requests`);
  }
}

if (errors.length) {
  console.error(`Static checks failed (${errors.length}):\n${errors.map((error) => `- ${error}`).join('\n')}`);
  process.exitCode = 1;
} else console.log(`Static checks passed: ${pages.length} pages, metadata, unique IDs, anchors, local-only runtime resources and public-source secret patterns.`);
