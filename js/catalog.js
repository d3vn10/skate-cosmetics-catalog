// Loads the catalog manifest and answers filter/sort queries.
// Filters are described by FACETS: each one reads a list of values from an item,
// so adding a facet (or a new manifest field) means adding one entry here.

export async function loadCatalog(url = 'data/cosmetics.json') {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${url} (HTTP ${res.status})`);
  return normalize(await res.json());
}

function normalize(data) {
  const categories = (data.categories || []).map(c => ({ ...c, short: c.name.replace(/\s*\(.*\)\s*$/, '') }));
  const categoryById = new Map(categories.map(c => [c.id, c]));

  const rarities = (data.rarities || []).map((r, order) => ({ ...r, order }));
  const rarityById = new Map(rarities.map(r => [r.id, r]));

  // Game-data items name their thumbnail textures (gameThumb / gameThumbLarge). When the manifest sets
  // game.imageBase (a path or URL) the images are looked up as <imageBase>/<texture name>.<imageExt>.
  const { imageBase, imageExt = 'webp' } = data.game || {};
  const imageFor = name => (imageBase && name ? `${imageBase.replace(/\/$/, '')}/${name}.${imageExt}` : '');

  const ids = new Set();
  const items = (data.items || []).map(raw => {
    if (!raw.id) throw new Error('Every item needs an id');
    if (ids.has(raw.id)) throw new Error(`Duplicate item id: ${raw.id}`);
    ids.add(raw.id);

    const rarity = rarityById.get(raw.rarity);
    const it = {
      ...raw,
      tags: raw.tags || [],
      price: typeof raw.price === 'number' ? raw.price : null,
      categoryName: categoryById.get(raw.category)?.short ?? raw.category ?? 'Uncategorized',
      rarityName: rarity?.name ?? raw.rarity ?? '',
      rarityColor: rarity?.color ?? '#9aa4b2',
      rarityOrder: rarity?.order ?? -1,
    };
    it.thumbnail = raw.thumbnail || imageFor(raw.gameThumb) || undefined;
    it.thumbnailLarge = raw.thumbnailLarge || imageFor(raw.gameThumbLarge) || undefined;
    it._search = [it.name, it.id, it.brand, it.source, ...it.tags].filter(Boolean).join(' ').toLowerCase();
    return it;
  });

  const catCounts = new Map();
  items.forEach(i => catCounts.set(i.category, (catCounts.get(i.category) || 0) + 1));

  return {
    game: data.game || {},
    categories,
    rarities,
    items,
    catCounts,
    byId: new Map(items.map(i => [i.id, i])),
  };
}

// Category groups, like the game's Apparel / Accessories / Board panels. Categories missing here fall into "Other".
export const GROUPS = [
  { id: 'board', name: 'Board', cats: ['decks', 'trucks', 'wheels', 'griptape', 'stickers'] },
  { id: 'apparel', name: 'Apparel', cats: ['tops', 'bottoms', 'shoes', 'socks', 'outfits', 'costumes'] },
  { id: 'accessories', name: 'Accessories', cats: ['hats', 'eyewear', 'accessories', 'hairstyles'] },
  { id: 'skater', name: 'Skater', cats: ['body', 'tattoos', 'gestures', 'communication'] },
  { id: 'profile', name: 'Profile', cats: ['player-card'] },
  { id: 'other', name: 'Other', cats: ['build-kit', 'other'] },
];
export const groupOf = cat => GROUPS.find(g => g.cats.includes(cat))?.id ?? 'other';

// ---------- facets ----------

const cleanSet = s => (s || '').replace(/\s*\(\s*\$[^)]*\)\s*$/, '').trim();

/**
 * key    URL parameter and filter-state key
 * label  panel heading
 * get    (item, ctx) -> array of values the item has
 * name   (value, catalog) -> display label
 */
export const FACETS = [
  { key: 'rarity', label: 'Rarity',
    get: i => (i.rarity ? [i.rarity] : []),
    name: (v, c) => c.rarities.find(r => r.id === v)?.name ?? v },
  { key: 'brand', label: 'Brand', get: i => (i.brand ? [i.brand] : []), name: v => v },
  { key: 'build', label: 'Game build',
    get: i => [...(i.gameBuilds || []), ...i.tags.filter(t => t.startsWith('only-in-')).map(t => 'only-' + t.slice(8))],
    name: v => (v.startsWith('only-') ? `Only in ${v.slice(5)}` : `In build ${v}`),
    sort: (a, b) => b.localeCompare(a) },
  { key: 'set', label: 'Set / pack', get: i => (cleanSet(i.source) ? [cleanSet(i.source)] : []), name: v => v },
  { key: 'art', label: 'Artwork', get: i => [i.thumbnail ? 'yes' : 'no'], name: v => (v === 'yes' ? 'Has artwork' : 'No artwork yet') },
  { key: 'names', label: 'Name source',
    get: i => [i.nameSource === 'path' ? 'path' : i.nameSource === 'game' ? 'game' : 'posts'],
    name: v => ({ game: 'From game files', path: 'Guessed from file path', posts: 'From EA posts' })[v] },
  { key: 'status', label: 'My collection', perProfile: true,
    get: (i, ctx) => [ctx.statusOf(i.id)],
    name: v => ({ owned: 'Owned', wishlist: 'Wishlist', none: 'Not owned' })[v],
    order: ['owned', 'wishlist', 'none'] },
];

export const SORTS = {
  name: { label: 'Name (A–Z)', cmp: (a, b) => a.name.localeCompare(b.name) },
  'name-desc': { label: 'Name (Z–A)', cmp: (a, b) => b.name.localeCompare(a.name) },
  'rarity-desc': { label: 'Rarity (highest first)', cmp: (a, b) => b.rarityOrder - a.rarityOrder || a.name.localeCompare(b.name) },
  newest: { label: 'Newest first', cmp: (a, b) => String(b.added || '').localeCompare(String(a.added || '')) || a.name.localeCompare(b.name) },
  'price-asc': { label: 'Price (low to high)', cmp: (a, b) => nullLast(a.price, b.price) || a.name.localeCompare(b.name) },
  'price-desc': { label: 'Price (high to low)', cmp: (a, b) => nullLast(b.price, a.price) || a.name.localeCompare(b.name) },
};

function nullLast(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a - b;
}

// ---------- filter state <-> URL ----------

export function emptyFilters() {
  return { search: '', group: 'all', category: 'all', sort: 'name', sel: Object.fromEntries(FACETS.map(f => [f.key, new Set()])) };
}

export function filtersFromParams(params) {
  const f = emptyFilters();
  f.search = params.get('q') || '';
  f.category = params.get('cat') || 'all';
  f.group = params.get('group') || 'all';
  f.sort = SORTS[params.get('sort')] ? params.get('sort') : 'name';
  FACETS.forEach(fc => {
    const v = params.get(fc.key);
    if (v) v.split('~').forEach(x => x && f.sel[fc.key].add(x));
  });
  return f;
}

export function filtersToParams(f) {
  const p = new URLSearchParams();
  if (f.search.trim()) p.set('q', f.search.trim());
  if (f.category !== 'all') p.set('cat', f.category);
  else if (f.group !== 'all') p.set('group', f.group);
  if (f.sort !== 'name') p.set('sort', f.sort);
  FACETS.forEach(fc => { if (f.sel[fc.key].size) p.set(fc.key, [...f.sel[fc.key]].join('~')); });
  return p;
}

export const activeFilterCount = f =>
  FACETS.reduce((n, fc) => n + f.sel[fc.key].size, 0) + !!f.search.trim();

// ---------- querying ----------

function matches(it, f, ctx, skipFacet) {
  if (f.category !== 'all' && it.category !== f.category) return false;
  if (f.category === 'all' && f.group !== 'all' && groupOf(it.category) !== f.group) return false;
  const q = f.search.trim().toLowerCase();
  if (q && !q.split(/\s+/).every(w => it._search.includes(w))) return false;
  for (const fc of FACETS) {
    const sel = f.sel[fc.key];
    if (!sel.size || fc.key === skipFacet) continue;
    if (!fc.get(it, ctx).some(v => sel.has(v))) return false;
  }
  return true;
}

/** Filtered, sorted items. Values inside one facet are OR-ed, facets are AND-ed. */
export function queryItems(items, f, ctx) {
  return items.filter(it => matches(it, f, ctx)).sort((SORTS[f.sort] ?? SORTS.name).cmp);
}

/** For each facet: Map(value -> count among items that match every other filter). */
export function facetCounts(items, f, ctx) {
  const out = {};
  for (const fc of FACETS) {
    const m = new Map();
    for (const it of items) {
      if (!matches(it, f, ctx, fc.key)) continue;
      for (const v of fc.get(it, ctx)) m.set(v, (m.get(v) || 0) + 1);
    }
    out[fc.key] = m;
  }
  return out;
}

/** Every value a facet can take over the whole catalog (used to build the filter panels). */
export function facetValues(items, fc, ctx, catalog) {
  const s = new Set();
  items.forEach(it => fc.get(it, ctx).forEach(v => s.add(v)));
  let vals = [...s];
  if (fc.order) vals = fc.order.filter(v => s.has(v));
  else if (fc.key === 'rarity') vals.sort((a, b) => catalog.rarities.findIndex(r => r.id === b) - catalog.rarities.findIndex(r => r.id === a));
  else vals.sort(fc.sort || ((a, b) => fc.name(a, catalog).localeCompare(fc.name(b, catalog))));
  return vals;
}
