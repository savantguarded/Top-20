// lib/config.js
// Runtime settings: DEFAULTS overlaid with the saved overrides object ("topTwentyConfig").
// It lives in Vercel Blob as a private file, SETTINGS_BLOB, written by /backstage with the store's
// own key (BLOB_READ_WRITE_TOKEN, added when the store is connected): no personal access token.
// No store or no file yet: DEFAULTS. A failed read keeps this instance's last good settings, so a
// storage hiccup can't bake defaults into a cached row.
// (Settings used to live in Edge Config; that store is kept as a backup but no longer read.)
//
// Freshness: getConfig({ fresh: true }) reads the file itself, past every cache. The catalog does
// that on each rebuild (a few times a day), and a poster does it when its card URL's tag shows
// newer settings, so a save shows on the next refresh without waiting out any cache.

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
const BLOB_CACHE_SECONDS = 300; // CDN copy of the settings file, for routine (non-fresh) reads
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

/** Resolved config for a raw overrides object (or null). */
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
 * Raw overrides object, or null when there is no store or no saved file. Throws on a read error.
 * `fresh` skips the Blob CDN copy. Used by /backstage so saves only touch its own keys.
 */
async function getRawOverrides({ fresh = false } = {}) {
  if (!useBlob()) return null;
  return readBlobOverrides(fresh);
}

// Per warm instance, for routine reads. Blob reads are metered, so this stays long; anything that
// must see a save straight away asks for a fresh read instead.
const CACHE_MS = BLOB_CACHE_SECONDS * 1000;
let cached = null;
let cachedAt = 0;

async function getConfig({ fresh = false } = {}) {
  if (!fresh && cached && Date.now() - cachedAt < CACHE_MS) return cached;
  let raw;
  try {
    raw = await getRawOverrides({ fresh });
  } catch {
    if (cached) return cached;
    raw = null;
  }
  return primeCache(resolveConfig(raw));
}

/** Set the cache to a known value, e.g. right after /backstage writes one. */
function primeCache(cfg) {
  cached = cfg;
  cachedAt = Date.now();
  return cfg;
}

module.exports = { useBlob, writeBlobOverrides, DEFAULTS, ART_MODES, CATALOGS, CATALOG_NAME_MAX, CATALOG_SHAPES, normalizeCatalogs, BETTER_POSTERS_URL, getConfig, getRawOverrides, resolveConfig, primeCache };
