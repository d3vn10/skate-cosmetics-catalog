// Loads the catalog manifest and answers filter/sort queries.
// Filters are described by FACETS: each one reads a list of values from an item,
// so adding a facet (or a new manifest field) means adding one entry here.

export async function loadCatalog(url = 'data/cosmetics.json', subtypesUrl = 'data/subtypes.json', brandsUrl = 'data/brands.json', iconsUrl = 'data/ui-icons.json', flagsUrl = 'data/item-flags.json') {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${url} (HTTP ${res.status})`);
  const catalog = normalize(await res.json());
  catalog.brands = { style: 'small', list: [], byId: new Map() };
  catalog.iconUrl = () => '';
  try {
    const b = await fetch(brandsUrl, { cache: 'no-cache' });
    if (b.ok) applyBrands(catalog, await b.json());
  } catch { /* no brand file: items keep no brand */ }
  try {
    const i = await fetch(iconsUrl, { cache: 'no-cache' });
    if (i.ok) catalog.iconUrl = iconResolver(await i.json());
  } catch { /* no icon file: badges show without icons */ }
  catalog.items.forEach(it => { it.flags = []; });
  try {
    const f = await fetch(flagsUrl, { cache: 'no-cache' });
    if (f.ok) applyFlags(catalog, await f.json());
  } catch { /* no flag file: items carry no flags */ }
  try {
    const sub = await fetch(subtypesUrl, { cache: 'no-cache' });
    if (sub.ok) registerSubtypes(await sub.json());
  } catch (err) {
    console.warn('Sub-types not loaded', err);
  }
  return catalog;
}

// <base>/<name>.<ext>, or the name itself when it already is a path or URL. Paths stay relative.
const imageUrl = (base, name, ext = 'webp') =>
  !name ? '' : /[/:]/.test(name) ? name : `${(base || '').replace(/\/$/, '')}${base ? '/' : ''}${name}.${ext}`;

/** Returns key -> image URL ('' when the key is unknown). Keys look like "rarity.epic"; see data/ui-icons.json. */
export function iconResolver(cfg) {
  const map = cfg.icons || {};
  return key => (key && map[key] ? imageUrl(cfg.base, map[key], cfg.ext) : '');
}

/**
 * Brands from data/brands.json. An item gets the first brand whose token is a whole word of its game file name
 * (exact token, never a substring); itemBrands (exact item id) wins. Unmatched items keep no brand.
 */
export function applyBrands(catalog, cfg) {
  const list = (cfg.brands || []).map(x => ({
    ...x,
    tokens: (x.tokens?.length ? x.tokens : [x.id]).map(t => String(t).toLowerCase()),
    logoUrl: imageUrl(cfg.logoBase, x.logo, cfg.logoExt),
  }));
  const byId = new Map(list.map(x => [x.id, x]));
  catalog.brands = { style: cfg.style === 'medium' ? 'medium' : 'small', list, byId };
  const byToken = new Map();
  for (const br of list) for (const t of br.tokens) if (!byToken.has(t)) byToken.set(t, br.id);
  for (const it of catalog.items) {
    const bid = (cfg.itemBrands || {})[it.id] || it._tokens.map(t => byToken.get(t)).find(Boolean);
    if (!bid) continue;
    it.brand = bid;
    it._search += ' ' + (byId.get(bid)?.name ?? bid).toLowerCase();
  }
}

// Game file name tokens ("own_bottompants_adidas_trackloose_00001" -> bottompants, adidas, trackloose), used by sub-type rules.
const tokensOf = raw => (raw.gamePath || '').split('/').pop()
  .replace(/^own_/, '').replace(/_(\d{5}|default)$/, '')
  .split('_').map(t => t.toLowerCase()).filter(t => t && t !== 'gen' && t !== 'own');
const folderOf = raw => ((raw.gamePath || '').split('/')[1] || '').toLowerCase();

function normalize(data) {
  const categories = (data.categories || []).map(c => ({ ...c, short: c.name.replace(/\s*\(.*\)\s*$/, '') }));
  const categoryById = new Map(categories.map(c => [c.id, c]));

  const rarities = (data.rarities || []).map((r, order) => ({ ...r, order }));
  const rarityById = new Map(rarities.map(r => [r.id, r]));

  // Game-data items name their thumbnail textures (gameThumb / gameThumbLarge). When the manifest sets
  // game.imageBase (a path or URL) the images are looked up as <imageBase>/<texture name>.<imageExt>.
  const { imageBase, imageExt = 'webp' } = data.game || {};
  const imageFor = name => (imageBase && name ? `${imageBase.replace(/\/$/, '')}/${name}.${imageExt}` : '');
  // Same for 3D models: items with gameModel (set by tools/apply_models.py) load <modelBase>/<gameModel>.<modelExt>.
  // An explicit item.model (a path or URL) wins. Items without either show their image.
  const { modelBase, modelExt = 'glb' } = data.game || {};
  const modelFor = name => (modelBase && name ? `${modelBase.replace(/\/$/, '')}/${name}.${modelExt}` : '');

  // Not cosmetics (replay-editor filters, frames, camera and locomotion options). Left in data/cosmetics.json, hidden here.
  const HIDDEN_CATEGORIES = new Set(['other']);

  const ids = new Set();
  const items = (data.items || []).filter(raw => !HIDDEN_CATEGORIES.has(raw.category)).map(raw => {
    if (!raw.id) throw new Error('Every item needs an id');
    if (ids.has(raw.id)) throw new Error(`Duplicate item id: ${raw.id}`);
    ids.add(raw.id);

    const rarity = rarityById.get(raw.rarity);
    const it = {
      ...raw,
      tags: (raw.tags || []).filter(t => !HIDDEN_TAGS.has(t)),
      price: typeof raw.price === 'number' ? raw.price : null,
      categoryName: categoryById.get(raw.category)?.short ?? raw.category ?? 'Uncategorized',
      rarityName: rarity?.name ?? raw.rarity ?? '',
      rarityColor: rarity?.color ?? '#9aa4b2',
      rarityOrder: rarity?.order ?? -1,
    };
    it.thumbnail = raw.thumbnail || imageFor(raw.gameThumb) || undefined;
    it.thumbnailLarge = raw.thumbnailLarge || imageFor(raw.gameThumbLarge) || undefined;
    it.model = raw.model || modelFor(raw.gameModel) || undefined;
    it._tokens = tokensOf(raw);
    it._folder = folderOf(raw);
    it.addedIn = raw.addedIn || (raw.gameBuilds?.length ? [...raw.gameBuilds].sort()[0] : '');
    it.rewards = rewardsOf(raw);
    it.season = seasonOf(raw);
    it.district = raw.district || null; // { id, level } -> see data.districts
    it._search = [it.name, it.id, it.brand, it.source, ...it.tags].filter(Boolean).join(' ').toLowerCase();
    return it;
  });

  const catCounts = new Map();
  items.forEach(i => catCounts.set(i.category, (catCounts.get(i.category) || 0) + 1));

  // Season pass badges show the season's final reward. data.seasons[].finalReward (an item id) wins;
  // otherwise the costume on that season's premium track is used, when the manifest has one.
  const seasons = new Map((data.seasons || []).map(x => [String(x.id), { ...x }]));
  items.forEach(i => {
    const pass = i.rewards.find(r => r.type === 'pass');
    if (!pass) return;
    const k = String(pass.season);
    if (!seasons.has(k)) seasons.set(k, { id: k, name: k === '0' ? 'Early access' : `Season ${k}` });
    const s = seasons.get(k);
    if (!s.finalReward && pass.tier === 'premium' && i.category === 'costumes') s.finalReward = i.id;
  });

  return {
    game: data.game || {},
    seasons,
    districts: new Map((data.districts || []).map(d => [d.id, d])),
    categories,
    rarities,
    items,
    catCounts,
    byId: new Map(items.map(i => [i.id, i])),
  };
}

// Category groups, like the game's Apparel / Accessories / Board panels. Categories missing here fall into "Other".
export const GROUPS = [
  // Nav order. Each group shows only its own categories. "other" has no nav slot and is reached through All.
  { id: 'apparel', name: 'Apparel', cats: ['tops', 'bottoms', 'shoes', 'socks', 'outfits', 'costumes', 'hats', 'eyewear', 'accessories'] },
  { id: 'skateboard', name: 'Skateboard', cats: ['decks', 'trucks', 'wheels', 'griptape', 'stickers'] },
  { id: 'build-kit', name: 'Build kit', cats: ['build-kit'] },
  { id: 'profile', name: 'Profile', cats: ['player-card', 'gestures', 'communication', 'tattoos', 'hairstyles', 'body'] },
  { id: 'other', name: 'Other', cats: ['other'], hidden: true },
];
// Old section ids keep working in shared links (#/browse?group=deck opens Skateboard).
export const GROUP_ALIASES = { deck: 'skateboard' };
export const canonicalGroup = g => GROUP_ALIASES[g] || g;
export const groupOf = cat => GROUPS.find(g => g.cats.includes(cat))?.id ?? 'other';
export const visibleGroups = GROUPS.filter(g => !g.hidden);

// ---------- how an item is obtained ----------
// Markers come from item.rewards when the manifest has it, e.g.
//   { "type": "pass", "season": 3, "tier": "free" | "premium" }
//   { "type": "event", "name": "Halloween", "how": "earned" | "sold" }
//   { "type": "exclusive", "name": "Xbox Game Pass", "kind": "platform" | "fundraiser" | "pack" }
// and are otherwise derived from the existing tags/source so current data shows something.
const seasonOf = raw => {
  const t = (raw.tags || []).find(x => /^season-\d+$/.test(x));
  return t ? Number(t.slice(7)) : null;
};

// Tags kept in the data but never shown or searched. Early access is hidden everywhere:
// play before public launch was under NDA, so its item history can't be verified (Devan, 2026-12-05).
export const HIDDEN_TAGS = new Set(['early-access']);

export function rewardsOf(raw) {
  if (Array.isArray(raw.rewards)) return raw.rewards;
  const tags = raw.tags || [];
  const out = [];
  const season = seasonOf(raw);
  // A pass item with no known season (e.g. tagged early-access) gets no pass label.
  if (season != null && (tags.includes('pass-free') || tags.includes('pass-premium'))) {
    out.push({ type: 'pass', season, tier: tags.includes('pass-premium') ? 'premium' : 'free' });
  }
  const src = (raw.source || '').replace(/\s*\(\s*\$[^)]*\)\s*$/, '').trim();
  if (/pack/i.test(src) && !out.length) {
    out.push({ type: 'exclusive', name: src, kind: 'pack', limited: tags.includes('exclusive') });
  }
  return out;
}

export const rewardLabel = r => r.type === 'pass'
  ? `${r.season === 0 ? 'Early access' : `Season ${r.season}`} pass · ${r.tier === 'premium' ? 'Premium' : 'Free'}`
  : r.type === 'event' ? `${r.name} event · ${r.how === 'sold' ? 'Sold' : 'Earned'}`
  : r.name || 'Exclusive';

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
  { key: 'brand', label: 'Brand', get: i => (i.brand ? [i.brand] : []), name: (v, c) => c.brands?.byId.get(v)?.name ?? v },
  { key: 'added', label: 'Added in build', get: i => (i.addedIn ? [i.addedIn] : []), name: v => `Build ${v}`, sort: (a, b) => b.localeCompare(a) },
  { key: 'reward', label: 'How to get',
    get: i => i.rewards.map(r => r.type === 'pass' ? `pass-${r.tier}` : r.type === 'event' ? `event-${r.how || 'earned'}` : `exclusive-${r.kind || 'other'}`)
      .concat(i.district ? ['district'] : []),
    name: v => ({ 'pass-free': 'Season pass · free', 'pass-premium': 'Season pass · premium', 'event-earned': 'Event reward',
      'event-sold': 'Event bundle (sold)', 'exclusive-pack': 'Packs & bundles', 'exclusive-platform': 'Platform exclusive',
      'exclusive-fundraiser': 'Fundraiser', 'exclusive-other': 'Exclusive', district: 'District box' })[v] || v },
  { key: 'season', label: 'Season', get: i => (i.season == null ? [] : [String(i.season)]),
    name: v => (v === '0' ? 'Early access' : `Season ${v}`), sort: (a, b) => a - b },
  { key: 'set', label: 'Set / pack', get: i => (cleanSet(i.source) ? [cleanSet(i.source)] : []), name: v => v },
  { key: 'art', label: 'Artwork', get: i => [i.thumbnail ? 'yes' : 'no'], name: v => (v === 'yes' ? 'Has artwork' : 'No artwork yet') },
  { key: 'model', label: '3D model', get: i => [i.model ? 'yes' : 'no'], name: v => (v === 'yes' ? 'Has 3D model' : 'No 3D model yet') },
  { key: 'status', label: 'My collection', perProfile: true,
    get: (i, ctx) => [ctx.statusOf(i.id)],
    name: v => ({ owned: 'Owned', wishlist: 'Wishlist', none: 'Not owned' })[v],
    order: ['owned', 'wishlist', 'none'] },
];

// ---------- item flags (data/item-flags.json) ----------
// Notes attached to items by exact item id or exact game path, e.g. special effects the 3D viewer cannot show.
// Each flag type gets a fact row on the item page and a yes/no filter. status: confirmed | suspected | none
// ("none" = checked, does not apply: hidden). Suspected flags show as unverified.
export const FLAG_STATUSES = ['confirmed', 'suspected', 'none'];
export function applyFlags(catalog, cfg) {
  for (let i = FACETS.length - 1; i >= 0; i--) if (FACETS[i].flag) FACETS.splice(i, 1);
  const types = cfg.types || {};
  const byKey = new Map();
  catalog.items.forEach(it => { byKey.set(it.id, it); if (it.gamePath) byKey.set(it.gamePath.toLowerCase(), it); });
  for (const [key, flags] of Object.entries(cfg.items || {})) {
    const it = byKey.get(key) || byKey.get(key.toLowerCase());
    if (!it) { console.warn(`item-flags: no item ${key}`); continue; }
    for (const [type, f] of Object.entries(flags)) {
      if (!types[type]) { console.warn(`item-flags: unknown flag type ${type}`); continue; }
      const status = FLAG_STATUSES.includes(f.status) ? f.status : 'suspected';
      it.flags.push({ type, label: types[type].label || type, status, note: f.note || '' });
    }
  }
  for (const [type, t] of Object.entries(types)) {
    const label = t.label || type;
    FACETS.push({
      key: `flag-${type}`, label, flag: true,
      get: i => [i.flags.some(f => f.type === type && f.status !== 'none') ? 'yes' : 'no'],
      name: v => (v === 'yes' ? `Has ${label.toLowerCase()}` : `No ${label.toLowerCase()}`),
    });
  }
}

// ---------- sub-types (data/subtypes.json) ----------
// Each facet in the config becomes a filter: values come from the rule table, first matching rule wins.
function subtypeOf(it, source, rules, categories) {
  if (categories && !categories.includes(it.category)) return [];
  const cands = source === 'folder' ? [it._folder] : it._tokens;
  for (const r of rules) if (cands.some(c => r.re.test(c))) return [r.label];
  return [];
}

export function registerSubtypes(config) {
  for (let i = FACETS.length - 1; i >= 0; i--) if (FACETS[i].sub) FACETS.splice(i, 1);
  for (const f of config.facets || []) {
    if (FACETS.some(x => x.key === f.key)) { console.warn(`Sub-type key already used: ${f.key}`); continue; }
    const rules = (f.rules || []).map(r => ({ label: r.label, re: new RegExp(`^(?:${r.match})$`, 'i') }));
    FACETS.push({
      key: f.key,
      label: f.label,
      categories: f.categories || [],
      sub: true,
      tabs: !!f.tabs,
      get: it => subtypeOf(it, f.source, rules, f.categories),
      name: v => v,
      order: [...new Set(rules.map(r => r.label))],
    });
  }
}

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
  f.group = canonicalGroup(params.get('group') || 'all');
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
    if (fc.categories && !fc.categories.includes(it.category)) return false;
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
