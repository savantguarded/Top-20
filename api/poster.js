// api/poster.js
// /poster/:type/:imdb/:rank.jpg -- renders one card image (see vercel.json, api/catalog.js).
// Query: shape (portrait|landscape), src (tmdb|betterposters|custom), img (TMDB image path:
// the base for src=tmdb, the fallback otherwise), lg (TMDB clearlogo path to draw), ctx (status
// label), corner (tl|tr), tmdb (TMDB id), pv (TMDB streaming-service logo path, landscape only),
// rf / pf (rank number / status tag font, lib/fonts.js ids; absent = Inter), v (cache tag, unused here).
// Provider sources fall back to TMDB's own image if they fail or are slow, so a card always renders.

const { applyOverlays } = require('../lib/badge');
const { withCors } = require('../lib/cors');
const { getConfig, BETTER_POSTERS_URL } = require('../lib/config');
const { cardTags } = require('../lib/cardtag');

// Well under vercel.json's 15s maxDuration, so our TMDB fallback always gets to run. (A timed-out
// image makes Nuvio/Stremio silently show another addon's art instead.)
const PROVIDER_TIMEOUT_MS = 8000;
const TMDB_TIMEOUT_MS = 5000;
const TMDB_IMG = { portrait: 'https://image.tmdb.org/t/p/w500', landscape: 'https://image.tmdb.org/t/p/w1280' };
const TMDB_PATH = /^\/[\w.-]+$/;

async function fetchImage(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: controller.signal });
    return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fill a provider template. Order matters: key/id tokens that mention tmdb or mdblist are
 * matched before the generic "anything containing id" rule, which takes the imdb id (covers
 * {imdbId}, {id}, {imdb_id}, ...). Keys are filled server-side only, never sent to clients.
 */
function buildImageUrl(template, { imdbId, tmdbId, type, imagePath }) {
  return template
    .replace(/\{[^{}]*tmdb[^{}]*key[^{}]*\}/gi, () => encodeURIComponent(process.env.TMDB_API_KEY || ''))
    .replace(/\{[^{}]*mdblist[^{}]*\}/gi, () => encodeURIComponent(process.env.MDBLIST_API_KEY || ''))
    .replace(/\{[^{}]*tmdb[^{}]*id[^{}]*\}/gi, () => encodeURIComponent(tmdbId || ''))
    .replace(/\{[^{}]*backdrop[^{}]*\}/gi, () => imagePath || '')
    .replace(/\{[^{}]*type[^{}]*\}/gi, () => (type === 'series' ? 'tv' : 'movie'))
    .replace(/\{[^{}]*id[^{}]*\}/gi, () => encodeURIComponent(imdbId));
}

// A card URL whose `v` tag doesn't match this instance's settings was made from newer ones (a
// save since they were cached): read them fresh, at most once a minute per instance, so old card
// URLs still held by clients can't turn every request into a metered settings read.
const FRESH_READ_GAP_MS = 60000;
let lastFreshRead = 0;

async function settingsFor(shape, v) {
  const cfg = await getConfig();
  if (!v || v === cardTags(cfg)[shape] || Date.now() - lastFreshRead < FRESH_READ_GAP_MS) return cfg;
  lastFreshRead = Date.now();
  return getConfig({ fresh: true });
}

function providerTemplate(src, shape, cfg) {
  if (src === 'betterposters') return BETTER_POSTERS_URL;
  if (src === 'custom') return shape === 'landscape' ? cfg.backdropUrlTemplate : cfg.posterUrlTemplate;
  return null;
}

module.exports = withCors(async (req, res) => {
  const q = req.query;
  if (!q.imdb) {
    res.status(400).json({ err: 'missing imdb id' });
    return;
  }
  const shape = q.shape === 'landscape' ? 'landscape' : 'portrait';
  const corner = q.corner === 'tr' ? 'tr' : 'tl';
  // 0 = unranked (Coming Soon): no numeral, no vignette.
  const parsedRank = parseInt(q.rank, 10);
  const rank = Number.isFinite(parsedRank) ? Math.max(0, parsedRank) : 1;
  // Legacy URLs (catalogs still cached on a client from before this scheme): bp/art/fallback.
  const img = q.img || q.bp || (q.fallback || '').replace(/^https:\/\/image\.tmdb\.org\/t\/p\/\w+/, '');
  const src = q.src || q.art || (shape === 'portrait' ? 'custom' : 'tmdb');

  const cfg = await settingsFor(shape, q.v);
  const template = providerTemplate(src, shape, cfg);
  let image = null;
  if (template) {
    image = await fetchImage(buildImageUrl(template, { imdbId: q.imdb, tmdbId: q.tmdb, type: q.type, imagePath: img }), PROVIDER_TIMEOUT_MS);
  }
  if (!image && TMDB_PATH.test(img)) image = await fetchImage(TMDB_IMG[shape] + img, TMDB_TIMEOUT_MS);
  if (!image) {
    res.status(404).json({ err: 'image not found' });
    return;
  }

  const wantProvider = shape === 'landscape' && q.pv && TMDB_PATH.test(q.pv);
  const [logo, providerLogo] = await Promise.all([
    q.lg && TMDB_PATH.test(q.lg) ? fetchImage(`https://image.tmdb.org/t/p/w500${q.lg}`, TMDB_TIMEOUT_MS) : null,
    wantProvider ? fetchImage(`https://image.tmdb.org/t/p/w154${q.pv}`, TMDB_TIMEOUT_MS) : null,
  ]);

  try {
    const out = await applyOverlays(image, {
      rank,
      statusLabel: q.ctx || null,
      corner,
      shape,
      logo,
      providerLogo,
      // Portrait: vignette only on TMDB art (providers style their own). Landscape: always.
      vignette: shape === 'landscape' || src === 'tmdb',
      rankFont: q.rf,
      pillFont: q.pf,
    });
    res.setHeader('Content-Type', 'image/jpeg');
    // A day: card URLs already change with every rank, label or art-setting change (catalog `v`
    // tag), so the same URL always means the same image. Only re-render when one is new.
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=86400, stale-while-revalidate=3600');
    res.status(200).send(out);
  } catch (e) {
    res.status(500).json({ err: String((e && e.message) || e) });
  }
});
