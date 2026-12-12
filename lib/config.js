// lib/config.js
// Runtime settings: DEFAULTS overlaid with the saved overrides object ("topTwentyConfig").
// Where it lives:
//  - Vercel Blob (when BLOB_READ_WRITE_TOKEN is set): a private file, SETTINGS_BLOB. /backstage
//    writes it with the store's own key, so saving needs no personal Vercel access token.
//  - Otherwise, or before the first Blob save: the "topTwentyConfig" Edge Config item (read only
//    here; the old write path in api/config.js needs a team-scoped VERCEL_API_TOKEN).
// With neither, or on any read error, everything silently uses DEFAULTS.

const { DEFAULT_FONT, fontId } = require('./fonts');

const BETTER_POSTERS_URL = 'https://btttr.cc/poster-n/imdb/poster-default/{imdbId}.jpg?tag=none';

const ART_MODES = {
  // Portrait:  tmdb = TMDB's own poster (title art included), untouched
  //            alternate = textless TMDB poster + our clearlogo above the pill
  //            betterposters = BETTER_POSTERS_URL; custom = posterUrlTemplate
  poster: ['tmdb', 'alternate', 'betterposters', 'custom'],
  // Landscape: tmdb = TMDB backdrop with the logo already in it (else falls back to alternate)
  //            alternate = textless TMDB backdrop, distinct from the main one, + our clearlogo
  //            custom = backdropUrlTemplate
  landscape: ['tmdb', 'alternate', 'custom'],
};

// The installable catalogs. Names and order are editable on /backstage (cfg.catalogs); ids and
// types are fixed, since clients key watched state and row settings on them.
const CATALOGS = [
  { type: 'movie', id: 'top-movies-today', name: 'Top Movies Today' },
  { type: 'series', id: 'top-shows-today', name: 'Top Shows Today' },
  // Mixed movies and shows. Declared as movie (a catalog takes one type); each item carries its
  // own type, which Nuvio reads per item.
  { type: 'movie', id: 'coming-soon', name: 'Coming Soon' },
];
const CATALOG_NAME_MAX = 40;
// Card orientation per row. 'install' follows the install link (/manifest.json portrait,
// /landscape/manifest.json landscape); the other two force that shape on every install.
const CATALOG_SHAPES = ['install', 'portrait', 'landscape'];

const DEFAULTS = {
  region: 'US', // country used for release-date checks
  catalogSize: 20,
  maxPages: 6, // cap on trending pages scanned to fill catalogSize
  foreignMinVoteCount: 50, // non-English candidates need this many TMDB votes

  posterArt: 'alternate',
  landscapeArt: 'alternate',
  // Provider templates for the 'custom' modes. Placeholders: {imdbId}/{id}, {tmdb_id}, {type}
  // (movie/tv), {tmdb_key}, {mdblist_key}, {backdrop_path}. See buildImageUrl() in api/poster.js.
  posterUrlTemplate: BETTER_POSTERS_URL,
  backdropUrlTemplate: 'https://image.tmdb.org/t/p/w1280{backdrop_path}',

  // Fonts baked into the cards (ids from lib/fonts.js), set separately for each overlay.
  rankFont: DEFAULT_FONT,
  pillFont: DEFAULT_FONT,

  // Alternate TMDB art steps through up to artRotationPool distinct images per title, one per
  // artRotationHours (staggered per title; see lib/art.js). 0 turns rotation off.
  artRotationHours: 48,
  artRotationPool: 4,

  catalogs: CATALOGS.map(({ id, name }) => ({ id, name, shape: 'install' })),

  movie: {
    justAddedWindowDays: 3, // after digital release
    nowStreamingWindowDays: 7, // after digital release
    blurayWindowDays: 7, // after physical release
    comingSoonWindowDays: 3, // before digital release
  },
  comingSoon: {
    windowDays: 30, // today..this many days ahead
    mode: 'notable', // 'notable' (real releases, soonest 20) or 'popular' (floor, most popular 20)
    minPerType: 6, // 'popular' mode: movies and shows each get at least this many (when they exist)
    minPopularity: 10, // 'popular' mode: TMDB popularity floor for candidates
  },
  show: {
    recencyWindowDays: 7, // episode-based tags
    newEpisodeWindowDays: 2, // New Episode tag: days after the episode airs
    comingSoonWindowDays: 7, // unaired shows: tag + catalog eligibility
  },
};

const SETTINGS_BLOB = 'settings/topTwentyConfig.json';
const BLOB_CACHE_SECONDS = 300; // CDN copy of the settings file; also the per-instance cache below
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;

/** The settings file from Blob: object, or null if it doesn't exist yet. Throws on read errors. */
async function readBlobOverrides(fresh) {
  // eslint-disable-next-line global-require
  const { get } = require('@vercel/blob');
  const r = await get(SETTINGS_BLOB, { access: 'private', useCache: !fresh });
  if (!r || r.statusCode !== 200) return null;
  return JSON.parse(await new Response(r.stream).text());
}

/** Save the overrides object to Blob (/backstage only). */
async function writeBlobOverrides(value) {
  // eslint-disable-next-line global-require
  const { put } = require('@vercel/blob');
  await put(SETTINGS_BLOB, JSON.stringify(value), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: BLOB_CACHE_SECONDS,
  });
}

let edgeConfigClient;
function getEdgeConfigClient() {
  if (edgeConfigClient !== undefined) return edgeConfigClient;
  edgeConfigClient = null;
  if (!process.env.EDGE_CONFIG) return null;
  try {
    // eslint-disable-next-line global-require
    const { createClient } = require('@vercel/edge-config');
    edgeConfigClient = createClient(process.env.EDGE_CONFIG);
  } catch {
    // leave null: defaults only
  }
  return edgeConfigClient;
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Deep merge; undefined/null/'' overrides are ignored so partial items fall back per key. */
function mergeDeep(base, override) {
  if (!isPlainObject(override)) return base;
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (isPlainObject(value) && isPlainObject(base[key])) out[key] = mergeDeep(base[key], value);
    else if (value !== undefined && value !== null && value !== '') out[key] = value;
  }
  return out;
}

/** Saved catalog list made safe: known ids only, each once, all present, names trimmed, shapes valid. */
function normalizeCatalogs(list) {
  const saved = Array.isArray(list) ? list : [];
  const out = [];
  for (const entry of saved) {
    const known = CATALOGS.find((c) => entry && c.id === entry.id);
    if (!known || out.some((c) => c.id === known.id)) continue;
    const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, CATALOG_NAME_MAX) : '';
    const shape = CATALOG_SHAPES.includes(entry.shape) ? entry.shape : 'install';
    out.push({ id: known.id, name: name || known.name, shape });
  }
  for (const c of CATALOGS) if (!out.some((o) => o.id === c.id)) out.push({ id: c.id, name: c.name, shape: 'install' });
  return out;
}

/** Resolved config for a raw Edge Config item (or null). */
function resolveConfig(overrides) {
  const raw = overrides || {};
  const cfg = mergeDeep(DEFAULTS, raw);
  // A provider URL saved before portrait modes existed keeps working as 'custom'.
  if (!raw.posterArt && raw.posterUrlTemplate) cfg.posterArt = 'custom';
  if (cfg.landscapeArt === 'tmdb-logo') cfg.landscapeArt = 'tmdb'; // legacy value
  if (!ART_MODES.poster.includes(cfg.posterArt)) cfg.posterArt = DEFAULTS.posterArt;
  if (!ART_MODES.landscape.includes(cfg.landscapeArt)) cfg.landscapeArt = DEFAULTS.landscapeArt;
  cfg.catalogs = normalizeCatalogs(cfg.catalogs);
  cfg.rankFont = fontId(cfg.rankFont);
  cfg.pillFont = fontId(cfg.pillFont);
  cfg.artRotationHours = Math.max(0, Number(cfg.artRotationHours) || 0);
  cfg.artRotationPool = Math.min(6, Math.max(1, Math.floor(Number(cfg.artRotationPool) || 1)));
  return cfg;
}

/**
 * Raw overrides object, or null. Used by /backstage so saves only touch its own keys. `fresh`
 * skips the Blob CDN copy (the settings page reads its own latest save).
 */
async function getRawOverrides({ fresh = false } = {}) {
  if (useBlob()) {
    try {
      const saved = await readBlobOverrides(fresh);
      if (saved) return saved;
    } catch {
      // fall through to Edge Config
    }
  }
  const client = getEdgeConfigClient();
  if (!client) return null;
  try {
    return (await client.get('topTwentyConfig')) || null;
  } catch {
    return null;
  }
}

// Per warm instance. Longer with Blob, whose reads are metered: with its CDN copy, a save
// reaches every instance within about 10 minutes (the instance that saved, at once).
const cacheMs = () => (useBlob() ? BLOB_CACHE_SECONDS * 1000 : 30000);
let cached = null;
let cachedAt = 0;

async function getConfig() {
  if (cached && Date.now() - cachedAt < cacheMs()) return cached;
  return primeCache(resolveConfig(await getRawOverrides()));
}

/** Set the cache to a known value, e.g. right after /backstage writes one. */
function primeCache(cfg) {
  cached = cfg;
  cachedAt = Date.now();
  return cfg;
}

module.exports = { useBlob, writeBlobOverrides, DEFAULTS, ART_MODES, CATALOGS, CATALOG_NAME_MAX, CATALOG_SHAPES, normalizeCatalogs, BETTER_POSTERS_URL, getConfig, getRawOverrides, resolveConfig, primeCache };
