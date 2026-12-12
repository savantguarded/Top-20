// api/catalog.js
// /catalog/:type/:id.json -- the ranked list as Stremio meta previews (see vercel.json).
// Per item:
//  - poster:          portrait card from /poster (rank, status pill, art per Portrait art)
//                     Alternate TMDB art (both shapes) rotates daily per title (lib/art.js).
//  - landscapePoster: landscape card from /poster (art per Landscape art). Nuvio reads this
//                     first for landscape cards and draws nothing over it, so every mode ships
//                     its logo baked in, plus the top streaming service's logo (bottom right).
//  - background:      clean TMDB backdrop, no overlays (full-screen backdrop in Wuplay, etc.)
//  - logo:            TMDB clearlogo, for clients that use it elsewhere
//  - released/genres/description: home-screen baseline (date line, ambient genres); see
//                     previewMeta() in lib/tmdb.js. The primary meta addon still owns details.
// Detail pages stay the metadata addon's job (and lib/meta.js as fallback).
// Edge-cached for an hour; tagged `catalog` so /backstage can drop it on save.

const crypto = require('crypto');
const { getTopMovies, getTopShows, getComingSoon } = require('../lib/tmdb');
const { withCors } = require('../lib/cors');
const { getConfig, BETTER_POSTERS_URL } = require('../lib/config');
const { pickRotating } = require('../lib/art');
const { DEFAULT_FONT } = require('../lib/fonts');

// Bump when the rendering changes, so clients re-fetch cards instead of reusing cached ones.
const RENDER_VERSION = 4;

const tag = (...parts) => crypto.createHash('sha1').update([RENDER_VERSION, ...parts].join('|')).digest('hex').slice(0, 8);

/** { src, img, lg } for the portrait card. Alternate falls back to TMDB's poster (no logo). */
function portraitArt(item, mode, cfg) {
  if (mode === 'betterposters' || mode === 'custom') return { src: mode, img: item.poster_path };
  const alt = mode === 'alternate' && pickRotating(item.posterPool, `${item.imdbId}|portrait`, cfg.artRotationHours);
  if (alt) return { src: 'tmdb', img: alt, lg: item.logo_path };
  return { src: 'tmdb', img: item.poster_path };
}

/** { src, img, lg } for the landscape card. Default TMDB falls back to alternate + our logo. */
function landscapeArt(item, mode, cfg) {
  if (mode === 'custom') return { src: 'custom', img: item.backdrop_path };
  if (mode === 'tmdb' && item.logo_backdrop_path) return { src: 'tmdb', img: item.logo_backdrop_path };
  const img = pickRotating(item.backdropPool, `${item.imdbId}|landscape`, cfg.artRotationHours) || item.backdrop_path;
  return { src: 'tmdb', img, lg: item.logo_path };
}

function cardUrl(base, type, item, rank, art, extra) {
  if (!art.img && art.src === 'tmdb') return undefined; // providers may still have art for it
  const p = new URLSearchParams({ ...extra, src: art.src });
  if (art.img) p.set('img', art.img);
  if (art.lg) p.set('lg', art.lg);
  if (item.tmdbId) p.set('tmdb', item.tmdbId);
  if (item.context) p.set('ctx', item.context);
  return `${base}/poster/${type}/${item.imdbId}/${rank}.jpg?${p}`;
}

module.exports = withCors(async (req, res) => {
  const { type, id } = req.query;
  // Landscape rows (the /landscape/ install, or a row set to Landscape on /backstage): wide cards
  // in Nuvio with its Landscape posters toggle off. With the toggle off Nuvio always draws
  // `poster` (only the toggle makes it read landscapePoster), so landscape rows ship the landscape
  // card as `poster` too, in a landscape-shaped slot. Toggle on, it reads landscapePoster.

  let items;
  try {
    if (type === 'movie' && id === 'top-movies-today') items = await getTopMovies();
    else if (type === 'series' && id === 'top-shows-today') items = await getTopShows();
    else if (type === 'movie' && id === 'coming-soon') items = await getComingSoon();
    else {
      res.status(404).json({ err: 'unknown catalog' });
      return;
    }
  } catch (e) {
    res.status(500).json({ err: String((e && e.message) || e) });
    return;
  }

  const cfg = await getConfig();
  // Per-row Orientation on /backstage overrides the install link; 'install' keeps it.
  const rowShape = (cfg.catalogs.find((c) => c.id === id) || {}).shape || 'install';
  const landscapeLayout = rowShape === 'install' ? req.query.layout === 'landscape' : rowShape === 'landscape';
  const posterShape = landscapeLayout ? 'landscape' : 'poster';
  const base = `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
  const posterTemplate = { betterposters: BETTER_POSTERS_URL, custom: cfg.posterUrlTemplate }[cfg.posterArt] || '';
  // Fonts ride on the card URL (only when not Inter, so default URLs stay as they were): a font
  // change is a new URL, so clients and the edge fetch fresh cards instead of cached ones.
  const fontParams = {};
  if (cfg.rankFont !== DEFAULT_FONT) fontParams.rf = cfg.rankFont;
  if (cfg.pillFont !== DEFAULT_FONT) fontParams.pf = cfg.pillFont;
  const portraitTag = tag('portrait', cfg.posterArt, posterTemplate);
  const landscapeTag = tag('landscape-960', cfg.landscapeArt, cfg.landscapeArt === 'custom' ? cfg.backdropUrlTemplate : '');

  // Coming Soon is unranked (rank 0 draws no numeral) and mixed: each item keeps its own type.
  const ranked = id !== 'coming-soon';
  const metas = items.map((item, idx) => {
    const rank = ranked ? idx + 1 : 0;
    const itemType = item.type || type;
    const landscapeExtra = { shape: 'landscape', v: landscapeTag, ...fontParams };
    if (item.provider_logo_path) landscapeExtra.pv = item.provider_logo_path;
    const landscapePoster = cardUrl(base, itemType, item, rank, landscapeArt(item, cfg.landscapeArt, cfg), landscapeExtra);
    return {
      id: item.imdbId,
      type: itemType,
      name: item.name,
      releaseInfo: item.releaseInfo || undefined,
      released: item.released,
      genres: item.genres && item.genres.length ? item.genres : undefined,
      description: item.description,
      poster: (landscapeLayout && landscapePoster) || cardUrl(base, itemType, item, rank, portraitArt(item, cfg.posterArt, cfg), { v: portraitTag, ...fontParams }),
      posterShape,
      background: item.main_backdrop_path ? `https://image.tmdb.org/t/p/original${item.main_backdrop_path}` : landscapePoster,
      landscapePoster,
      logo: item.logo_path ? `https://image.tmdb.org/t/p/w500${item.logo_path}` : undefined,
    };
  }).filter((m) => m.poster); // no card art at all: leave it out rather than show a blank tile

  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=10800, stale-while-revalidate=3600');
  res.setHeader('Vercel-Cache-Tag', 'catalog');
  res.setHeader('Content-Type', 'application/json');
  res.status(200).send(JSON.stringify({ metas }));
});
