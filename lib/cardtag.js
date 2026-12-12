// lib/cardtag.js
// The `v` cache tag on card URLs. It changes whenever a setting that alters the card image
// changes, so clients and the edge fetch a fresh card instead of a cached one. api/catalog.js
// stamps it; api/poster.js compares it to its own settings to spot that they are out of date.

const crypto = require('crypto');
const { BETTER_POSTERS_URL } = require('./config');

// Bump when the rendering changes, so clients re-fetch cards instead of reusing cached ones.
const RENDER_VERSION = 4;

const tag = (...parts) => crypto.createHash('sha1').update([RENDER_VERSION, ...parts].join('|')).digest('hex').slice(0, 8);

/** { portrait, landscape } tags for a resolved config. */
function cardTags(cfg) {
  const posterTemplate = { betterposters: BETTER_POSTERS_URL, custom: cfg.posterUrlTemplate }[cfg.posterArt] || '';
  return {
    portrait: tag('portrait', cfg.posterArt, posterTemplate),
    landscape: tag('landscape-960', cfg.landscapeArt, cfg.landscapeArt === 'custom' ? cfg.backdropUrlTemplate : ''),
  };
}

module.exports = { cardTags };
