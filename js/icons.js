// Simple filled glyphs (24x24) for category tiles. Unknown categories fall back to a generic tile,
// so a new category in the manifest needs no code change; add a glyph here only to give it an icon.
const G = {
  decks: '<path d="M3.2 15.6c-1.3-1.3-1-3.7.6-5.3l6-6c1.6-1.6 4-1.9 5.3-.6l.6.6c1.3 1.3 1 3.7-.6 5.3l-6 6c-1.6 1.6-4 1.9-5.3.6z" transform="translate(2.4 3) rotate(0)"/><circle cx="17.5" cy="18" r="2.6"/><circle cx="9" cy="20" r="1.6"/>',
  trucks: '<path d="M3 7h18v3h-3v3h-3v-3H9v3H6v-3H3z"/><circle cx="6" cy="17" r="2.6"/><circle cx="18" cy="17" r="2.6"/>',
  wheels: '<path fill-rule="evenodd" d="M12 3a9 9 0 100 18 9 9 0 000-18zm0 5a4 4 0 110 8 4 4 0 010-8z"/><circle cx="12" cy="12" r="1.3"/>',
  griptape: '<path d="M4 3h16v18H4z"/><g fill="#0000" stroke="currentColor" stroke-width="0"><circle cx="9" cy="8" r="1" fill="#000" opacity=".35"/><circle cx="15" cy="8" r="1" fill="#000" opacity=".35"/><circle cx="9" cy="13" r="1" fill="#000" opacity=".35"/><circle cx="15" cy="13" r="1" fill="#000" opacity=".35"/><circle cx="12" cy="17" r="1" fill="#000" opacity=".35"/></g>',
  stickers: '<path d="M4 4h16v10l-6 6H4z"/><path d="M20 14h-6v6" fill="#000" opacity=".3"/>',
  hats: '<path d="M4 15c0-5 3-9 8-9s8 4 8 9v1H4zm14 2.2c2.5.2 4 .9 4 1.8 0 1.2-3.6 2-8 2s-8-.8-8-2c0-.5.5-.9 1.5-1.3L18 17.200z"/>',
  tops: '<path d="M8 3l-5 3 2 4 3-1.200V21h8V8.800L19 10l2-4-5-3c-.5 1.600-2 2.500-4 2.500S8.500 4.600 8 3z"/>',
  bottoms: '<path d="M6 3h12l1.500 18h-5.200L12 10.500 9.700 21H4.500z"/>',
  shoes: '<path d="M2 15.500V9c3 .5 5-.5 6-2.500l2 1c.7 1.500 2.500 2.500 4.500 2.800C19 10.700 22 12.500 22 15.500V18H2z"/><path d="M2 18h20v2H2z" opacity=".55"/>',
  accessories: '<path fill-rule="evenodd" d="M12 3l2.700 5.500 6 .9-4.400 4.200 1 6-5.300-2.800-5.300 2.800 1-6L3.300 9.400l6-.9z"/>',
  hairstyles: '<path d="M12 3c-4.400 0-7 3-7 7.500V21h4v-6c0-2.500 1-4 3-4s3 1.500 3 4v6h4V10.500C19 6 16.400 3 12 3z"/>',
  costumes: '<path d="M12 3a2.200 2.200 0 011.700 3.600L21 14c1 1 .3 2.500-1.200 2.500H4.200C2.700 16.500 2 15 3 14l7.300-7.400A2.200 2.200 0 0112 3zM4 19h16v2H4z"/>',
  tattoos: '<path d="M15.500 3l5.500 5.500-3 1-1 3-5-5zM9 9.500l5.500 5.500-6.500 6.200c-1.500 1.200-3.500 1.300-5 .5C3 20 4.500 18 5 17z"/>',
  gestures: '<path d="M12 2.500a2.500 2.500 0 110 5 2.500 2.500 0 010-5zM7 9h10l-1.500 5-1.200-.5V21h-2.300v-5h-2v5H8.700v-7.500L8.500 14z"/>',
  'player-card': '<path fill-rule="evenodd" d="M3 5h18v14H3zm3 3.500h5v5H6zM13 9h5v1.800h-5zm0 3.200h5V14h-5z"/>',
  socks: '<path d="M8 3h8v9l4 4.500c1.200 1.500.4 3.500-1.500 3.500H12c-1.500 0-2.500-.8-3-2L8 15z"/>',
  eyewear: '<path fill-rule="evenodd" d="M2 8h20v2l-1 6a3 3 0 01-3 2.500 3 3 0 01-3-2.500l-.5-3h-5L9 16a3 3 0 01-3 2.500A3 3 0 013 16L2 10z"/>',
  outfits: '<path d="M9 3l3 3 3-3 5 3.500-1.500 4.500L17 10v11H7V10l-1.500 1L4 6.500z"/>',
  body: '<path d="M12 2.500c-3.700 0-6 2.800-6 6.500 0 4 2 7.500 4 8.500v3h4v-3c2-1 4-4.500 4-8.500 0-3.700-2.300-6.500-6-6.500zM9.500 9.500a1 1 0 110 2 1 1 0 010-2zm5 0a1 1 0 110 2 1 1 0 010-2z"/>',
  'build-kit': '<path d="M12 2.500l8.500 4.700v9.600L12 21.500l-8.500-4.700V7.200z"/><path d="M12 12l8.500-4.800M12 12v9.500M12 12L3.500 7.200" stroke="#000" stroke-opacity=".4" stroke-width="1.200" fill="none"/>',
  communication: '<path d="M4 4h16a1 1 0 011 1v11a1 1 0 01-1 1h-8l-5 4v-4H4a1 1 0 01-1-1V5a1 1 0 011-1z"/>',
  other: '<circle cx="5.500" cy="12" r="2.200"/><circle cx="12" cy="12" r="2.200"/><circle cx="18.500" cy="12" r="2.200"/>',
  all: '<path d="M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z"/>',
};
const FALLBACK = '<path d="M12 3l9 5v8l-9 5-9-5V8z"/>';

export function iconSVG(category, cls = 'ico') {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${G[category] || FALLBACK}</svg>`;
}

// Acquisition markers. Each returns a small SVG; colors come from CSS (currentColor + classes).
export const markIcons = {
  // scout badge: a stitched patch shape; `inner` is the season's final reward glyph or number
  scout: (inner = '') => `<svg class="mk" viewBox="0 0 32 36" aria-hidden="true"><path class="mk-fill" d="M16 1l13 5v12c0 8-6 14-13 17C9 32 3 26 3 18V6z"/><path d="M16 4l10 4v10c0 6.300-4.600 11-10 13.600C10.600 29 6 24.300 6 18V8z" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1.200" stroke-dasharray="2 1.600"/>${inner}</svg>`,
  event: '<svg class="mk" viewBox="0 0 24 24" aria-hidden="true"><path class="mk-fill" d="M3 7a2 2 0 002-2h14a2 2 0 002 2v3a2 2 0 000 4v3a2 2 0 00-2 2H5a2 2 0 00-2-2v-3a2 2 0 000-4z"/><path d="M12 7.500l1.300 2.700 3 .4-2.200 2.100.5 3-2.600-1.400-2.600 1.400.5-3L7.700 10.600l3-.4z" fill="rgba(0,0,0,.55)"/></svg>',
  sold: '<svg class="mk" viewBox="0 0 24 24" aria-hidden="true"><path class="mk-fill" d="M3 3h9l9 9-9 9-9-9z"/><circle cx="7.500" cy="7.500" r="1.800" fill="rgba(0,0,0,.55)"/></svg>',
  exclusive: '<svg class="mk" viewBox="0 0 24 24" aria-hidden="true"><path class="mk-fill" d="M12 2l2.500 6.500L21 9l-5 4.500L17.500 21 12 17.500 6.500 21 8 13.500 3 9l6.500-.5z"/></svg>',
  district: (level = '') => `<svg class="mk" viewBox="0 0 32 32" aria-hidden="true"><path class="mk-fill" d="M16 1l13.500 7.800v14.400L16 31 2.500 23.200V8.800z"/><text x="16" y="21" text-anchor="middle" font-size="13" font-weight="700" fill="#111" font-family="Anton, sans-serif">${level}</text></svg>`,
};
