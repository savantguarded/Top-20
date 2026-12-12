// lib/fonts.js
// Fonts the rank number and status pill can use, picked separately on /backstage (rankFont,
// pillFont). Each is a static Bold TTF in assets/fonts (Latin-only subset, all SIL OFL), loaded
// by resvg on its own, so only the chosen font is ever read. vercel.json's includeFiles ships
// the folder with api/poster.js, since the file name is picked at runtime.
//
// To add one: drop a static Bold TTF in assets/fonts and add a line here. `family` must match
// the font's own family name (name ID 1), or resvg won't find it.

const path = require('path');

const FONTS = {
  inter: { label: 'Inter', family: 'Inter', file: 'Inter-Bold.ttf' },
  geist: { label: 'Geist', family: 'Geist', file: 'Geist-Bold.ttf' },
  roboto: { label: 'Roboto', family: 'Roboto', file: 'Roboto-Bold.ttf' },
  dmsans: { label: 'DM Sans', family: 'DM Sans', file: 'DMSans-Bold.ttf' },
  poppins: { label: 'Poppins', family: 'Poppins', file: 'Poppins-Bold.ttf' },
  manrope: { label: 'Manrope', family: 'Manrope', file: 'Manrope-Bold.ttf' },
};
const DEFAULT_FONT = 'inter';
const FONT_IDS = Object.keys(FONTS);

const fontId = (id) => (FONTS[id] ? id : DEFAULT_FONT);

/** { family, weight, resvg } for an id; unknown ids get Inter. */
function getFont(id) {
  const f = FONTS[fontId(id)];
  return {
    family: f.family,
    weight: '700',
    resvg: { fontFiles: [path.join(__dirname, '..', 'assets', 'fonts', f.file)], loadSystemFonts: false, defaultFontFamily: f.family },
  };
}

module.exports = { FONTS, FONT_IDS, DEFAULT_FONT, fontId, getFont };
