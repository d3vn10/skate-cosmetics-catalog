// Loads the catalog manifest and answers filter/sort queries.
// Every filter is driven by the item's fields, so adding a new field
// to the manifest only needs a matching entry in queryItems().

export async function loadCatalog(url = 'data/cosmetics.json') {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${url} (HTTP ${res.status})`);
  return normalize(await res.json());
}

function normalize(data) {
  const categories = (data.categories || []).map(c => ({ ...c }));
  const categoryById = new Map(categories.map(c => [c.id, c]));

  const rarities = (data.rarities || []).map((r, order) => ({ ...r, order }));
  const rarityById = new Map(rarities.map(r => [r.id, r]));

  const ids = new Set();
  const items = (data.items || []).map(raw => {
    if (!raw.id) throw new Error('Every item needs an id');
    if (ids.has(raw.id)) throw new Error(`Duplicate item id: ${raw.id}`);
    ids.add(raw.id);

    const rarity = rarityById.get(raw.rarity);
    return {
      ...raw,
      tags: raw.tags || [],
      hasArt: !!(raw.thumbnail || raw.thumbnailLarge),
      price: typeof raw.price === 'number' ? raw.price : null,
      categoryName: categoryById.get(raw.category)?.name ?? raw.category ?? 'Uncategorized',
      rarityName: rarity?.name ?? raw.rarity ?? '',
      rarityColor: rarity?.color ?? '#9aa4b2',
      rarityOrder: rarity?.order ?? -1,
    };
  });

  const tags = [...new Set(items.flatMap(i => i.tags))].sort();

  return {
    game: data.game || {},
    categories,
    rarities,
    items,
    tags,
    byId: new Map(items.map(i => [i.id, i])),
  };
}

export const SORTS = {
  name: { label: 'Name (A–Z)', cmp: (a, b) => a.name.localeCompare(b.name) },
  'price-asc': { label: 'Price (low → high)', cmp: (a, b) => nullLast(a.price, b.price) || a.name.localeCompare(b.name) },
  'price-desc': { label: 'Price (high → low)', cmp: (a, b) => nullLast(b.price, a.price) || a.name.localeCompare(b.name) },
  'rarity-desc': { label: 'Rarity (highest first)', cmp: (a, b) => b.rarityOrder - a.rarityOrder || a.name.localeCompare(b.name) },
  newest: { label: 'Newest first', cmp: (a, b) => String(b.added || '').localeCompare(String(a.added || '')) || a.name.localeCompare(b.name) },
};

function nullLast(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a - b;
}

/**
 * @param {object[]} items   catalog items
 * @param {object}   f       filter state (see app.js)
 * @param {(id:string)=>string} statusOf  returns 'owned' | 'wishlist' | 'none' for the active profile
 */
export function queryItems(items, f, statusOf) {
  const q = f.search.trim().toLowerCase();
  const min = f.minPrice === '' || f.minPrice == null ? null : Number(f.minPrice);
  const max = f.maxPrice === '' || f.maxPrice == null ? null : Number(f.maxPrice);

  const out = items.filter(it => {
    if (f.category !== 'all' && it.category !== f.category) return false;
    if (f.rarity !== 'all' && it.rarity !== f.rarity) return false;
    if (f.status !== 'all' && statusOf(it.id) !== f.status) return false;
    if (f.art === 'has' && !it.hasArt) return false;
    if (f.art === 'missing' && it.hasArt) return false;
    if (min !== null && (it.price == null || it.price < min)) return false;
    if (max !== null && (it.price == null || it.price > max)) return false;
    if (f.tags.size && ![...f.tags].every(t => it.tags.includes(t))) return false;
    if (q) {
      const hit = it.name.toLowerCase().includes(q)
        || it.id.toLowerCase().includes(q)
        || it.tags.some(t => t.toLowerCase().includes(q));
      if (!hit) return false;
    }
    return true;
  });

  return out.sort(SORTS[f.sort]?.cmp ?? SORTS.name.cmp);
}
