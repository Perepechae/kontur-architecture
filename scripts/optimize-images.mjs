#!/usr/bin/env node
/**
 * Rebuild responsive photographs from the eight SHA-verified input JPEGs.
 * Six are the supplied Figma copies; two are licensed Commons replacements.
 * Usage: node scripts/optimize-images.mjs --source /path/to/verified-kontur-sources
 * The sources are intentionally excluded from the repository. No network calls.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);

function option(name, fallback) {
  const index = args.indexOf(name);
  if (index === -1) return fallback;
  if (!args[index + 1] || args[index + 1].startsWith('--')) {
    throw new Error(`Missing value after ${name}`);
  }
  return args[index + 1];
}

if (args.includes('--help') || !args.includes('--source')) {
  console.log('Usage: node scripts/optimize-images.mjs --source /path/to/verified-kontur-sources [--out assets/images] [--registry assets/images/registry.json]');
  process.exit(args.includes('--help') ? 0 : 1);
}

const sourceDirectory = path.resolve(option('--source'));
const outputDirectory = path.resolve(option('--out', path.join(projectRoot, 'assets/images')));
const registryFile = path.resolve(option('--registry', path.join(projectRoot, 'assets/images/registry.json')));
const registry = JSON.parse(await readFile(registryFile, 'utf8'));
if (!Array.isArray(registry) || registry.length !== 8 || registry.some(item => item.project !== 'KONTUR')) {
  throw new Error('Expected the KONTUR-only registry with exactly eight photographs.');
}

const widths = [480, 800, 1280, 1920, 2560];
const encoding = {
  avif: { quality: 63, effort: 5, chromaSubsampling: '4:4:4' },
  webp: { quality: 85, effort: 5, smartSubsample: true },
  jpg: { quality: 88, progressive: true, mozjpeg: true, chromaSubsampling: '4:4:4' },
};
// Preserve detail in foliage, the Eames interior and the replacement facades.
const encodingOverrides = {
  pines: { avif: { quality: 75 } },
  interior: { avif: { quality: 75 } },
  field: { avif: { quality: 75 } },
  apartment: { avif: { quality: 75 } },
  'tugendhat-detail': { avif: { quality: 75 } },
};
const digest = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
const images = [];

// Limit concurrent native work; this also keeps the script usable on a laptop.
sharp.concurrency(2);
sharp.cache({ memory: 128 });
await mkdir(outputDirectory, { recursive: true });

for (const item of registry) {
  if (!/^[a-z0-9-]+$/.test(item.key) || path.basename(item.localName) !== item.localName) {
    throw new Error('Unsafe key or source filename in photograph registry.');
  }
  const bytes = await readFile(path.join(sourceDirectory, item.localName));
  const sha1 = digest('sha1', bytes);
  const expectedInputSha1 = item.input_sha1 ?? item.embedded_sha1;
  if (!expectedInputSha1 || sha1 !== expectedInputSha1) {
    throw new Error(`${item.localName}: the input does not match its verified source SHA-1.`);
  }
  const metadata = await sharp(bytes, { failOn: 'warning' }).metadata();
  const swapsAxes = [5, 6, 7, 8].includes(metadata.orientation);
  const sourceWidth = swapsAxes ? metadata.height : metadata.width;
  const sourceHeight = swapsAxes ? metadata.width : metadata.height;
  const limit = item.key === 'pines-interior' ? 1920 : 2560;
  const selectedWidths = widths.filter(width => width <= sourceWidth && width <= limit);
  if (!selectedWidths.length) selectedWidths.push(sourceWidth);
  const variants = [];

  for (const width of selectedWidths) {
    const base = sharp(bytes, { failOn: 'warning' })
      .rotate()
      .toColorspace('srgb')
      .resize({ width, withoutEnlargement: true, kernel: sharp.kernel.lanczos3 });
    const produced = await Promise.all(Object.entries(encoding).map(async ([format, settings]) => {
      const effectiveSettings = { ...settings, ...encodingOverrides[item.key]?.[format] };
      const file = `${item.key}-${width}.${format}`;
      const pipeline = base.clone();
      if (format === 'avif') pipeline.avif(effectiveSettings);
      if (format === 'webp') pipeline.webp(effectiveSettings);
      if (format === 'jpg') pipeline.jpeg(effectiveSettings);
      const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
      await writeFile(path.join(outputDirectory, file), data);
      return {
        file,
        format,
        width: info.width,
        height: info.height,
        bytes: info.size,
        sha256: digest('sha256', data),
        license: item.license,
        licenseUrl: item.licenseUrl,
      };
    }));
    variants.push(...produced);
  }

  images.push({
    key: item.key,
    description: item.description,
    source: {
      kind: item.input_sha1 ? 'wikimedia-commons-original' : 'provided-figma-embedded-copy',
      file: item.localName,
      width: metadata.width,
      height: metadata.height,
      orientation: metadata.orientation ?? 1,
      orientedWidth: sourceWidth,
      orientedHeight: sourceHeight,
      bytes: bytes.length,
      sha1,
      sha256: digest('sha256', bytes),
      verifiedInputSha1: expectedInputSha1,
      matchesVerifiedInputSha1: sha1 === expectedInputSha1,
      suppliedRegistrySha1: item.embedded_sha1 ?? null,
      matchesSuppliedEmbeddedSha1: item.embedded_sha1 ? sha1 === item.embedded_sha1 : null,
      knownUpstreamSha1: item.sha1,
      matchesKnownUpstreamSha1: item.sha1 ? sha1 === item.sha1 : null,
    },
    attribution: {
      author: item.author,
      title: item.file,
      sourceUrl: item.sourceUrl,
      license: item.license,
      licenseUrl: item.licenseUrl,
      registryReference: `registry.json#${item.key}`,
    },
    changes: [
      'EXIF orientation normalized, where present; original aspect ratio retained.',
      'Resized without upscaling using Lanczos3 and converted to sRGB.',
      'Re-encoded as AVIF, WebP and progressive JPEG; no baked-in crop, retouching or generated content.',
      'EXIF and other embedded metadata removed; authorship and licensing retained in registry.json and the credits page.',
      'Responsive image variants retain the same Creative Commons license as the source, including ShareAlike where applicable.',
    ],
    variants,
  });
  console.log(`${item.key}: ${sourceWidth}×${sourceHeight} → ${variants.length} files (${selectedWidths.join(', ')} px)`);
}

const manifest = {
  schemaVersion: 1,
  project: 'KONTUR',
  sourceCollection: 'Six supplied KONTUR Figma photographs and two verified licensed Commons exterior replacements',
  encoder: { sharp: sharp.versions.sharp, vips: sharp.versions.vips, avif: sharp.versions.heif },
  encoding,
  encodingOverrides,
  sourceFilesIncluded: false,
  note: 'Source hashes identify the exact verified inputs. Original six handoff copies and two new Commons originals are distinguished per image; a handoff copy need not be byte-identical to its upstream original.',
  images,
};
await writeFile(path.join(outputDirectory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Completed: ${images.length} photographs, ${images.reduce((sum, item) => sum + item.variants.length, 0)} variants.`);
