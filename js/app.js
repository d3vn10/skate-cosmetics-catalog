import {
  loadCatalog, GROUPS, canonicalGroup, visibleGroups, groupOf, queryItems, facetCounts, facetValues, FACETS, SORTS,
  emptyFilters, filtersFromParams, filtersToParams, activeFilterCount, rewardLabel,
} from './catalog.js';
import { ProfileStore } from './store.js';
import { iconSVG, markIcons } from './icons.js';
import { startWobble } from './wobble.js';

const store = new ProfileStore();
const view = document.getElementById('view');
const navSearch = document.getElementById('nav-search');
const ripBtn = document.getElementById('rip');
const ripMenu = document.getElementById('rip-menu');
const toastEl = document.getElementById('toast');

let catalog = null;
let filters = emptyFilters();
let toastTimer = null;
let viewPage = null;       // which page's markup is in #view
let navCount = 0;          // in-app navigations, so "Back" knows whether history.back() stays on the site
let browseState = null;    // {items, shown, observer} for the grid currently on screen
let savedBrowse = null;    // {hash, y, shown} to restore when coming back from an item
let lastBrowseHash = '#/browse';

const CHUNK = 60;          // cards appended per infinite-scroll step
const ctx = { statusOf: id => store.status(id) };
const setFacet = FACETS.find(f => f.key === 'set');

// Rip card banner presets (used until someone uploads their own background).
const BANNERS = {
  concrete: 'linear-gradient(135deg,#4b4f57,#2a2c31)',
  sunset: 'linear-gradient(120deg,#ff7a59,#c43ad6 60%,#5b2bd6)',
  blueprint: 'repeating-linear-gradient(45deg,#0a6fd8 0 10px,#0b7ff0 10px 20px)',
  grape: 'linear-gradient(180deg,#6a4bd0,#f08bd0)',
  hazard: 'repeating-linear-gradient(-45deg,#f5c400 0 12px,#151515 12px 24px)',
  moss: 'linear-gradient(135deg,#1f6b45,#0e2d22)',
};

// ---------- helpers ----------

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const fmtPrice = it => it.price == null ? '—' : `${it.price.toLocaleString()}${it.currency ? ' ' + it.currency : ''}`;
const slug = v => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
// Game UI icon by key (data/ui-icons.json, e.g. "rarity.epic"). Returns '' when the key or its image is missing;
// a failed load removes the image (or swaps in data-fallback text) via the error listener at the bottom.
const iconTag = (key, cls = '', fallback = '') => {
  const url = catalog.iconUrl(key);
  return url ? `<img class="uic ${cls}" src="${esc(url)}" alt="" loading="lazy" decoding="async"${fallback ? ` data-fallback="${esc(fallback)}"` : ''}>` : '';
};
const statusLabel = st => ({ owned: 'Owned', wishlist: 'Wishlist', none: 'Not owned' })[st];
const browseHref = params => '#/browse' + (params && Object.keys(params).length ? '?' + new URLSearchParams(params) : '');
const isImageUrl = v => /^(data:image\/|https?:|\/|\.\/|img\/)/.test(v || '');

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
}

// Item art: a real image when the manifest has one, otherwise the category glyph on the card gradient.
const artHTML = it => `${iconSVG(it.category)}${it.thumbnail ? `<img src="${esc(it.thumbnail)}" alt="" loading="lazy">` : ''}`;
document.addEventListener('error', e => {
  if (e.target.tagName === 'IMG' && e.target.closest('.art, .stage')) e.target.remove();
  if (e.target.tagName === 'image') e.target.remove();
}, true);

// ---------- acquisition markers ----------

function markHTML(r, big = false) {
  const label = rewardLabel(r);
  let svg;
  if (r.type === 'pass') {
    const season = catalog.seasons.get(String(r.season));
    const reward = season?.finalReward && catalog.byId.get(season.finalReward);
    const inner = reward?.thumbnail
      ? `<image href="${esc(reward.thumbnail)}" x="6" y="7" width="20" height="20" preserveAspectRatio="xMidYMid slice"/>`
      : `<text x="16" y="23" text-anchor="middle" font-size="14" fill="#111" font-family="Anton, sans-serif">${r.season === 0 ? 'EA' : esc(r.season)}</text>`;
    svg = markIcons.scout(inner);
    return `<span class="mark pass ${r.tier === 'premium' ? 'gold' : 'silver'}${big ? ' big' : ''}" title="${esc(label)}">${svg}${big ? `<span>${esc(label)}</span>` : ''}</span>`;
  }
  // An explicit icon key wins; otherwise events look up event.<name> and exclusives platform.<platform or name>.
  const keys = [r.icon, r.type === 'event' ? `event.${slug(r.name)}` : `platform.${slug(r.platform || r.name)}`];
  const iconKey = keys.find(k => k && catalog.iconUrl(k));
  if (iconKey) svg = iconTag(iconKey, 'mk-img');
  else if (r.type === 'event') svg = r.how === 'sold' ? markIcons.sold : markIcons.event;
  else svg = markIcons.exclusive;
  const cls = r.type === 'event' ? `event ${r.how === 'sold' ? 'sold' : 'earned'}` : `exclusive ${esc(r.kind || '')}`;
  return `<span class="mark ${cls}${big ? ' big' : ''}" title="${esc(label)}">${svg}${big ? `<span>${esc(label)}</span>` : ''}</span>`;
}

// Brand name on the item page; with a logo it links to that brand's items.
function brandLineHTML(item) {
  const b = item.brand && (catalog.brands.byId.get(item.brand) || { id: item.brand, name: item.brand });
  if (!b) return `<div class="brand-line">${esc(catalog.game.name || '')}</div>`;
  const logo = b.logoUrl ? `<img src="${esc(b.logoUrl)}" alt="" loading="lazy">` : '';
  return `<a class="brand-line has-brand${logo ? ' has-logo' : ''}"${b.tile ? ` data-tile="${esc(b.tile)}"` : ''} href="${browseHref({ group: groupOf(item.category), brand: b.id })}" title="More ${esc(b.name)} items">${logo}<span class="brand-name">${esc(b.name)}</span></a>`;
}

function districtHTML(it, big = false) {
  if (!it.district) return '';
  const d = catalog.districts.get(it.district.id) || { name: it.district.id };
  const label = `${d.name} box · level ${it.district.level}`;
  const icon = d.icon ? `<img src="${esc(d.icon)}" alt="">` : '';
  return `<span class="mark district${big ? ' big' : ''}" title="${esc(label)}">${icon}${markIcons.district(esc(it.district.level))}${big ? `<span>${esc(label)}</span>` : ''}</span>`;
}

// ---------- rip card (profile) ----------

function ripCardHTML(p, cls = '') {
  const card = p.card || {};
  const bg = isImageUrl(card.banner) ? `url("${esc(card.banner)}") center/cover` : (BANNERS[card.banner] || BANNERS.concrete);
  const initials = p.name.split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
  const avatar = isImageUrl(card.avatar) ? `<img src="${esc(card.avatar)}" alt="">` : `<span>${esc(initials)}</span>`;
  return `<span class="rip-card ${cls}" style="--rip-bg:${esc(bg)}">
    <span class="rip-avatar">${avatar}</span>
    <span class="rip-text"><span class="rip-name">${esc(p.name)}</span><span class="rip-title">${esc(card.title || 'No title')}</span></span>
  </span>`;
}

function renderRip() {
  ripBtn.innerHTML = ripCardHTML(store.active, 'small');
  ripBtn.setAttribute('aria-label', `Profile: ${store.active.name}. Switch or edit`);
  ripMenu.innerHTML = `
    <div class="rip-list" role="group" aria-label="Profiles">
      ${store.profiles.map(p => `<button type="button" class="rip-option" data-switch="${esc(p.id)}" aria-pressed="${p.id === store.active.id}">${ripCardHTML(p, 'small')}</button>`).join('')}
    </div>
    <div class="rip-actions">
      <a class="btn ghost small" href="#/profiles">Edit card</a>
      <button type="button" class="btn ghost small" data-rip="new">New profile</button>
    </div>`;
}

function toggleRipMenu(open = ripMenu.hidden) {
  ripMenu.hidden = !open;
  ripBtn.setAttribute('aria-expanded', String(open));
}

// ---------- routing ----------

function route() {
  const raw = location.hash.replace(/^#/, '');
  const [path, query = ''] = raw.split('?');
  const [page = '', ...rest] = path.replace(/^\//, '').split('/');
  const params = new URLSearchParams(query);
  // Old shared links (#/?cat=...) open the browser.
  const p = page || (query ? 'browse' : 'home');
  return { page: p, arg: decodeURIComponent(rest.join('/')), params };
}

function render() {
  const { page, arg, params } = route();
  // Phones: a page change closes the search field that the magnifier opened.
  document.querySelector('.topbar')?.classList.remove('search-open');
  document.getElementById('search-toggle')?.setAttribute('aria-expanded', 'false');
  // Top-nav highlight: Home, Collection, or the group the browse page is showing.
  const grp = page === 'browse' ? (canonicalGroup(params.get('group') || '') || (params.get('cat') ? groupOf(params.get('cat')) : '')) : '';
  document.querySelectorAll('[data-nav]').forEach(a => {
    const active = page === 'home' ? a.dataset.nav === 'home'
      : page === 'profiles' ? a.dataset.nav === 'profiles'
      : page === 'browse' ? a.dataset.nav === grp
      : false;
    a.classList.toggle('active', active);
    a.toggleAttribute('aria-current', active);
  });
  document.body.classList.remove('filters-open');
  toggleRipMenu(false);
  if (viewPage === 'browse' && page !== 'browse') leaveBrowse();
  if (page !== 'browse') navSearch.value = '';

  if (page === 'profiles') renderProfiles();
  else if (page === 'item' && arg) renderItem(arg);
  else if (page === 'browse') {
    filters = filtersFromParams(params);
    navSearch.value = filters.search;
    renderBrowse();
  } else renderHome();
}

function leaveBrowse() {
  if (browseState) {
    savedBrowse = { hash: lastBrowseHash, y: window.scrollY, shown: browseState.shown };
    browseState.observer?.disconnect();
    browseState = null;
  }
  viewPage = null;
}

function syncUrl() {
  const p = filtersToParams(filters).toString();
  const hash = '#/browse' + (p ? '?' + p : '');
  lastBrowseHash = hash;
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

// ---------- home ----------

// Laid out like the game's Skaters menu: group panels down both sides, a finder in the middle.
function renderHome() {
  viewPage = 'home';
  document.title = `${catalog.game.name || 'Cosmetics'} · ${catalog.game.subtitle || 'Cosmetics Catalog'}`;
  const groupCount = id => catalog.items.filter(i => groupOf(i.category) === id).length;
  const panel = (g, style) => {
    const cats = catalog.categories.filter(c => groupOf(c.id) === g.id && catalog.catCounts.get(c.id));
    if (!cats.length) return '';
    return `<section class="home-panel ${style}">
      <a class="home-panel-head" href="${browseHref({ group: g.id })}">
        <h2>${esc(g.name)}</h2><span class="n">${groupCount(g.id).toLocaleString()}</span>
        ${style === 'big' ? iconSVG(cats[0].id, 'ico big-ico') : ''}
      </a>
      <div class="home-tiles">${cats.map(c => `
        <a class="home-tile" href="${browseHref({ cat: c.id })}" title="${esc(c.short)} (${catalog.catCounts.get(c.id)})" aria-label="${esc(c.short)}, ${catalog.catCounts.get(c.id)} items">${iconSVG(c.id)}</a>`).join('')}
      </div>
    </section>`;
  };
  const left = ['apparel', 'skateboard'], right = ['build-kit', 'profile'];
  const g = id => GROUPS.find(x => x.id === id);

  const count = params => queryItems(catalog.items, filtersFromParams(new URLSearchParams(params)), ctx).length;
  const latest = [...new Set(catalog.items.map(i => i.addedIn).filter(Boolean))].sort().pop();
  const finds = [
    { label: 'Season pass rewards', params: { reward: 'pass-free~pass-premium' }, icon: markIcons.scout('') , cls: 'gold' },
    { label: 'Packs and bundles', params: { reward: 'exclusive-pack' }, icon: markIcons.exclusive, cls: 'exclusive' },
    latest && { label: `Added in build ${latest}`, params: { added: latest }, icon: iconSVG('all'), cls: '' },
    { label: 'My wishlist', params: { status: 'wishlist' }, icon: '★', cls: 'wish' },
    { label: 'Owned', params: { status: 'owned' }, icon: '✓', cls: 'own' },
  ].filter(Boolean).map(f => ({ ...f, n: count(f.params) }));
  // Early access (id '0') is left out: it was under NDA before the public launch, so its history can't be verified.
  const seasons = [...catalog.seasons.values()].filter(s => s.id !== '0').sort((a, b) => a.id - b.id);

  view.innerHTML = `
    <div class="home">
      <h1 class="script-title">${esc(catalog.game.subtitle?.split(' ')[0] || 'Cosmetics')}</h1>
      <div class="home-grid">
        <div class="home-col">${left.map(id => panel(g(id), 'tiles')).join('')}</div>
        <div class="home-center">
          <form class="home-search" id="home-search" role="search">
            <label class="sr-only" for="home-q">Search cosmetics</label>
            <input id="home-q" type="search" placeholder="Find a deck, a hoodie, a brand…" autocomplete="off">
            <button class="btn" type="submit">Search</button>
          </form>
          <div class="finds">${finds.map(f => `
            <a class="find" href="${browseHref(f.params)}"><span class="find-ico ${f.cls}">${f.icon}</span>
              <span class="find-label">${esc(f.label)}</span><span class="n">${f.n.toLocaleString()}</span></a>`).join('')}
          </div>
          <a class="btn ghost all-link" href="${browseHref()}">Browse all ${catalog.items.length.toLocaleString()} items</a>
        </div>
        <div class="home-col">${right.map(id => panel(g(id), 'big')).join('')}</div>
      </div>
      ${seasons.length ? `<nav class="season-row" aria-label="Season pass rewards by season">
        <span class="season-label">Seasons</span>
        ${seasons.map(s => `<a class="season-num" href="${browseHref({ season: s.id })}" title="${esc(s.name)}">${esc(s.id)}</a>`).join('')}
      </nav>` : ''}
    </div>`;
  window.scrollTo(0, 0);
}

// ---------- browse ----------

function renderBrowse() {
  lastBrowseHash = location.hash || '#/browse';
  if (viewPage !== 'browse') {
    viewPage = 'browse';
    view.innerHTML = `
      <div class="page-head">
        <h1 class="script-title" id="b-title">Cosmetics</h1>
        <div class="meta" id="b-meta"></div>
      </div>
      <div class="browse">
        <aside class="filters" id="filters" aria-label="Filters"></aside>
        <section aria-label="Cosmetics">
          <div class="group-tabs" id="group-tabs" role="tablist" aria-label="Category groups"></div>
          <div class="cat-row">
            <kbd class="key" title="Previous category">Q</kbd>
            <div id="cat-tabs" class="cat-tabs" role="tablist" aria-label="Categories"></div>
            <kbd class="key" title="Next category">E</kbd>
          </div>
          <div class="sub-tabs" id="sub-tabs" hidden></div>
          <div class="brand-row" id="brand-row" hidden></div>
          <div class="toolbar">
            <button type="button" class="btn ghost filter-toggle" data-action="open-filters">Filters <span id="filter-badge"></span></button>
            <span class="count" id="b-count" aria-live="polite"></span>
            <div class="view-toggle" role="group" aria-label="View">
              <button type="button" data-view="grid" aria-pressed="true">Grid</button>
              <button type="button" data-view="list" aria-pressed="false">List</button>
              <button type="button" data-view="details" aria-pressed="false">Details</button>
            </div>
            <label class="density"><span class="muted">Per row</span>
              <input id="f-cols" type="range" min="0" max="8" step="1" aria-label="Items per row, 0 is automatic">
              <output id="f-cols-out" for="f-cols"></output>
            </label>
            <label class="sort">
              <span class="muted">Sort</span>
              <select id="f-sort">${Object.entries(SORTS).map(([k, s]) => `<option value="${k}">${esc(s.label)}</option>`).join('')}</select>
            </label>
          </div>
          <div class="chips" id="chips"></div>
          <div class="grid-box">
            <div id="grid" class="grid" data-view="grid"></div>
            <div id="sentinel" class="sentinel"></div>
          </div>
        </section>
      </div>`;
    buildFilterPanels();
    buildCatTabs();
    applyLayout();
  }
  updateBrowse();
}

// Two rows: group pills (Board, Apparel, ...) then icon tabs for the categories in that group.
// A section page is a closed catalog: its grid, facets, counts, Q/E row and search only see its own items.
// Only the overview pages (home, collection, all items) and bundle pages read across sections.
function sectionOf() { return filters.category !== 'all' ? groupOf(filters.category) : filters.group; }
function sectionItems() {
  const g = sectionOf();
  return g === 'all' ? catalog.items : catalog.items.filter(i => groupOf(i.category) === g);
}

// Brand row under the category row. Only on section pages, and only when some item in the section has a brand.
function buildBrandRow(counts) {
  const host = document.getElementById('brand-row');
  const fc = FACETS.find(f => f.key === 'brand');
  if (!host || !fc || sectionOf() === 'all') { if (host) host.hidden = true; return; }
  const sel = filters.sel.brand;
  const vals = facetValues(sectionItems(), fc, ctx, catalog).filter(v => (counts.brand.get(v) || 0) > 0 || sel.has(v));
  host.hidden = !vals.length;
  host.dataset.style = catalog.brands.style;
  host.innerHTML = vals.map(v => {
    const b = catalog.brands.byId.get(v) || { id: v, name: v };
    const n = counts.brand.get(v) || 0;
    const logo = b.logoUrl ? `<img src="${esc(b.logoUrl)}" alt="" loading="lazy">` : '';
    return `<button type="button" class="brand-chip${logo ? ' has-logo' : ''}"${b.tile ? ` data-tile="${esc(b.tile)}"` : ''} data-brand-pick="${esc(v)}" aria-pressed="${sel.has(v)}" title="${esc(b.name)} (${n})">${logo}<span class="brand-name">${esc(b.name)}</span><small>${n}</small></button>`;
  }).join('');
}

// Q/E row. A section lists its categories. A section that holds only its own category (build kit)
// lists the facet marked "tabs" instead, so the row never repeats the section name.
function tabFacetFor(cats) {
  if (cats.length !== 1) return null;
  return FACETS.find(fc => fc.sub && fc.tabs && fc.categories.includes(cats[0].id)) || null;
}
function clearTabFacets() { FACETS.forEach(f => { if (f.tabs) filters.sel[f.key].clear(); }); }
function buildCatTabs(counts = facetCounts(sectionItems(), filters, ctx)) {
  const g = sectionOf();
  const groups = [{ id: 'all', name: 'All' }, ...visibleGroups];
  document.getElementById('group-tabs').hidden = g !== 'all';
  document.getElementById('group-tabs').innerHTML = groups.map(x => {
    const n = x.id === 'all' ? catalog.items.length : catalog.items.filter(i => groupOf(i.category) === x.id).length;
    return `<button type="button" role="tab" class="group-tab" data-group="${x.id}" aria-selected="${x.id === g}">${esc(x.name)} <small>${n.toLocaleString()}</small></button>`;
  }).join('');
  const cats = g === 'all' ? catalog.categories : catalog.categories.filter(c => groupOf(c.id) === g);
  const allN = g === 'all' ? catalog.items.length : catalog.items.filter(i => groupOf(i.category) === g).length;
  const tf = tabFacetFor(cats);
  let tabs;
  if (tf) {
    const sel = filters.sel[tf.key];
    const iconId = cats[0].id;
    const vals = facetValues(sectionItems(), tf, ctx, catalog).filter(v => (counts[tf.key].get(v) || 0) > 0 || sel.has(v));
    tabs = `<button type="button" role="tab" class="cat-tab" data-cat="all" title="All (${allN})" aria-label="All, ${allN} items">${iconSVG('all')}<span class="cat-label">All</span></button>`
      + vals.map(v => {
        const n = counts[tf.key].get(v) || 0, label = tf.name(v, catalog);
        return `<button type="button" role="tab" class="cat-tab" data-sub="${esc(tf.key)}" data-val="${esc(v)}" title="${esc(label)} (${n})" aria-label="${esc(label)}, ${n} items">${iconSVG(iconId)}<span class="cat-label">${esc(label)}</span></button>`;
      }).join('');
  } else {
    tabs = [{ id: 'all', short: 'All' }, ...cats].filter(c => c.id === 'all' || (catalog.catCounts.get(c.id) || 0) > 0).map(c => {
      const n = c.id === 'all' ? allN : (catalog.catCounts.get(c.id) || 0);
      return `<button type="button" role="tab" class="cat-tab" data-cat="${esc(c.id)}" title="${esc(c.short)} (${n})" aria-label="${esc(c.short)}, ${n} items">
      ${iconSVG(c.id)}<span class="cat-label">${esc(c.short)}</span></button>`;
    }).join('');
  }
  document.getElementById('cat-tabs').innerHTML = tabs;
  document.getElementById('cat-tabs').dataset.section = g;
}

// One panel per facet that has at least two possible values, built from the current section only.
let panelSection = null;
function buildFilterPanels() {
  panelSection = sectionOf();
  const html = FACETS.map(fc => {
    if (fc.key === 'brand') return '';
    const vals = facetValues(sectionItems(), fc, ctx, catalog);
    if (vals.length < 2 && !fc.perProfile) return '';
    return `<section class="panel" data-panel="${fc.key}">
      <h2>${esc(fc.label)}${fc.perProfile ? ' <small id="f-profile-name"></small>' : ''}</h2>
      <div class="opts">${vals.map(v => `
        <label class="opt" data-val="${esc(v)}">
          <input type="checkbox" data-facet="${fc.key}" value="${esc(v)}">
          <span class="lbl">${esc(fc.name(v, catalog))}</span><span class="n"></span>
        </label>`).join('')}</div>
    </section>`;
  }).join('');
  document.getElementById('filters').innerHTML = `
    <div class="panel-actions">
      <button type="button" class="btn ghost" data-action="clear-filters">Clear all</button>
      <button type="button" class="btn close-filters" data-action="close-filters">Show results</button>
    </div>${html}`;
}

function updateBrowse() {
  const base = sectionItems();
  const items = queryItems(base, filters, ctx);
  const counts = facetCounts(base, filters, ctx);
  if (panelSection !== sectionOf()) buildFilterPanels();

  const catName = filters.category === 'all'
    ? (filters.group === 'all' ? 'Cosmetics' : GROUPS.find(g => g.id === filters.group)?.name || 'Cosmetics')
    : catalog.categories.find(c => c.id === filters.category)?.short || 'Cosmetics';
  document.getElementById('b-title').textContent = catName;
  document.title = `${catName} · ${catalog.game.name || 'Cosmetics'}`;
  // Section pages show their own total. The All page shows none; the overall total lives on home and the collection.
  document.getElementById('b-meta').textContent = sectionOf() === 'all' ? '' : `${base.length.toLocaleString()} ${GROUPS.find(g => g.id === sectionOf())?.name ?? ''} items`;
  document.getElementById('b-count').textContent = `${items.length.toLocaleString()} item${items.length === 1 ? '' : 's'}`;
  document.getElementById('f-sort').value = filters.sort;
  const pn = document.getElementById('f-profile-name');
  if (pn) pn.textContent = `· ${store.active.name}`;
  const n = activeFilterCount(filters);
  document.getElementById('filter-badge').textContent = n ? `(${n})` : '';

  const curGroup = filters.category !== 'all' ? groupOf(filters.category) : filters.group;
  buildCatTabs(counts);
  buildBrandRow(counts);
  document.querySelectorAll('.group-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.group === curGroup)));
  const tabPicked = FACETS.some(f => f.tabs && filters.sel[f.key].size);
  document.querySelectorAll('.cat-tab').forEach(b => {
    const on = b.dataset.sub ? filters.sel[b.dataset.sub].has(b.dataset.val) : b.dataset.cat === filters.category && !tabPicked;
    b.setAttribute('aria-selected', String(on));
    if (on) b.scrollIntoView({ block: 'nearest', inline: 'center' });
  });

  // Checked state and counts (counted among items that match every other filter).
  document.querySelectorAll('.panel[data-panel]').forEach(panel => {
    const key = panel.dataset.panel;
    const sel = filters.sel[key];
    panel.classList.toggle('active', sel.size > 0);
    panel.querySelectorAll('.opt').forEach(o => {
      const v = o.dataset.val;
      const c = counts[key].get(v) || 0;
      o.querySelector('input').checked = sel.has(v);
      o.querySelector('.n').textContent = c.toLocaleString();
      o.classList.toggle('zero', c === 0 && !sel.has(v));
    });
  });

  // Removable chips for everything except the category (the tab row shows it).
  const chips = [];
  if (filters.search.trim()) chips.push(['q', '', `“${filters.search.trim()}”`]);
  FACETS.forEach(fc => filters.sel[fc.key].forEach(v => chips.push([fc.key, v, fc.name(v, catalog)])));
  document.getElementById('chips').innerHTML = chips.map(([k, v, label]) =>
    `<button type="button" class="chip" data-chip="${esc(k)}" data-val="${esc(v)}" aria-label="Remove filter ${esc(label)}">${esc(label)} <b aria-hidden="true">×</b></button>`).join('');

  buildSubTabs(counts);
  startGrid(items);
}

// Sub-type rows (Type, Fit, Height, Kit type...) for the category or group on screen. One value at a time.
function buildSubTabs(counts) {
  const host = document.getElementById('sub-tabs');
  const cats = filters.category !== 'all' ? [filters.category]
    : (filters.group !== 'all' ? (GROUPS.find(g => g.id === filters.group)?.cats || []) : []);
  const rows = FACETS.filter(fc => fc.sub && !fc.tabs && fc.categories.some(c => cats.includes(c))).map(fc => {
    const sel = filters.sel[fc.key];
    const vals = facetValues(sectionItems(), fc, ctx, catalog).filter(v => (counts[fc.key].get(v) || 0) > 0 || sel.has(v));
    return { fc, sel, vals };
  }).filter(r => r.vals.length);
  host.hidden = !rows.length;
  host.innerHTML = rows.map(({ fc, sel, vals }) => `<div class="sub-row" role="group" aria-label="${esc(fc.label)}">
      <span class="sub-label">${esc(fc.label)}</span>
      ${vals.map(v => `<button type="button" class="sub-tab" data-sub="${esc(fc.key)}" data-val="${esc(v)}" aria-pressed="${sel.has(v)}">
        ${esc(fc.name(v, catalog))} <small>${(counts[fc.key].get(v) || 0).toLocaleString()}</small></button>`).join('')}
    </div>`).join('');
}

// Infinite scroll: render one chunk, then append more whenever the sentinel nears the viewport.
function startGrid(items) {
  browseState?.observer?.disconnect();
  const grid = document.getElementById('grid');
  const sentinel = document.getElementById('sentinel');
  const restore = savedBrowse && savedBrowse.hash === lastBrowseHash ? savedBrowse : null;
  savedBrowse = null;

  const state = browseState = { items, shown: 0, observer: null };
  grid.innerHTML = items.length ? '' : `<div class="empty">No items match these filters.
    <button type="button" class="btn" data-action="clear-filters">Clear filters</button></div>`;

  const more = (count = CHUNK) => {
    if (state !== browseState || state.shown >= items.length) return;
    const slice = items.slice(state.shown, state.shown + count);
    state.shown += slice.length;
    grid.insertAdjacentHTML('beforeend', slice.map(cardHTML).join(''));
  };
  more(restore ? Math.max(restore.shown, CHUNK) : CHUNK);
  if (restore) window.scrollTo(0, restore.y);

  state.observer = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) more(); }, { rootMargin: '900px 0px' });
  state.observer.observe(sentinel);
}

function cardHTML(it) {
  const st = store.status(it.id);
  const marks = it.rewards.map(r => markHTML(r)).join('') + districtHTML(it);
  return `<a class="card" href="#/item/${encodeURIComponent(it.id)}" style="--gem:${esc(it.rarityColor)}"
      aria-label="${esc(it.name)}, ${esc(it.categoryName)}${it.rewards.length ? ', ' + esc(it.rewards.map(rewardLabel).join(', ')) : ''}${st !== 'none' ? ', ' + statusLabel(st) : ''}">
    <div class="art">${artHTML(it)}${marks ? `<span class="marks">${marks}</span>` : ''}</div>
    <div class="strip"><i class="gem" title="${esc(it.rarityName)}"></i><span class="name">${esc(it.name)}</span></div>
    <div class="meta">${[it.categoryName, it.rarityName, it.addedIn ? `Build ${it.addedIn}` : '', ...it.rewards.map(rewardLabel)].filter(Boolean).map(m => `<span>${esc(m)}</span>`).join('')}</div>
    ${st !== 'none' ? `<span class="corner ${st}" aria-hidden="true">${st === 'owned' ? iconTag('ui.owned', 'ck', '✓') || '✓' : '★'}</span>` : ''}
  </a>`;
}

// ---------- browse layout: view mode and items per row, remembered per device ----------
const LAYOUT_KEY = 'browse-layout';
const VIEW_MODES = ['grid', 'list', 'details'];
const PHONE_QUERY = matchMedia('(max-width: 700px)');
function readLayout() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(LAYOUT_KEY)) || {}; } catch { saved = {}; }
  const view = VIEW_MODES.includes(saved.view) ? saved.view : 'grid';
  // 0 means automatic (card width). Phones start at 2 per row until the user picks a value.
  const cols = Number.isInteger(saved.cols) ? saved.cols : (PHONE_QUERY.matches ? 2 : 0);
  return { view, cols: Math.min(8, Math.max(0, cols)) };
}
let browseLayout = readLayout();
function saveLayout() { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(browseLayout)); } catch { /* storage blocked: keep the choice for this visit only */ } }
function applyLayout() {
  const grid = document.getElementById('grid');
  if (!grid) return;
  grid.dataset.view = browseLayout.view;
  if (browseLayout.cols) grid.style.setProperty('--cols-template', `repeat(${browseLayout.cols}, minmax(0, 1fr))`);
  else grid.style.removeProperty('--cols-template');
  document.querySelectorAll('.view-toggle [data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === browseLayout.view)));
  const range = document.getElementById('f-cols');
  if (range) { range.value = browseLayout.cols; range.disabled = browseLayout.view !== 'grid'; }
  const out = document.getElementById('f-cols-out');
  if (out) out.textContent = browseLayout.cols ? `${browseLayout.cols} per row` : 'Auto';
}

// Filter changes keep the URL in sync so any filtered view can be shared or bookmarked.
function applyFilters() { syncUrl(); updateBrowse(); }

function cycleCategory(dir) {
  const ids = [...document.querySelectorAll('.cat-tab[data-cat]')].map(b => b.dataset.cat);
  if (!ids.length) return;
  const i = Math.max(0, ids.indexOf(filters.category));
  filters.category = ids[(i + dir + ids.length) % ids.length];
  applyFilters();
}

// ---------- item page ----------

function renderItem(id) {
  const item = catalog.byId.get(id);
  if (!item) { toast('That item no longer exists'); location.hash = '#/browse'; return; }
  viewPage = 'item';
  document.title = `${item.name} · ${catalog.game.name || 'Cosmetics'}`;
  const hasModel = !!item.model;
  const set = setFacet.get(item)[0] || '';
  const sameCat = catalog.items.filter(i => i.category === item.category).sort((a, b) => a.name.localeCompare(b.name));
  const at = sameCat.findIndex(i => i.id === item.id);
  const nearby = sameCat.filter((_, i) => Math.abs(i - at) <= 6 && i !== at);
  const sameSet = set ? catalog.items.filter(i => i.id !== item.id && groupOf(i.category) === groupOf(item.category) && setFacet.get(i)[0] === set).slice(0, 18) : [];
  const how = item.rewards.map(r => markHTML(r, true)).join('');

  view.innerHTML = `
    <div class="crumbs">
      <button type="button" class="btn ghost" data-action="back"><kbd class="key">Esc</kbd> Back</button>
    </div>
    <div class="item-page">
      <div>
        <div class="stage" id="stage"></div>
        ${hasModel ? `<div class="stage-tools">
          <button type="button" class="btn ghost small" data-media="3d" aria-pressed="true">3D</button>
          <button type="button" class="btn ghost small" data-media="img" aria-pressed="false">Image</button>
          <button type="button" class="btn ghost small" data-viewer="rotate" data-3d aria-pressed="${!reducedMotion()}">Auto-rotate</button>
          <button type="button" class="btn ghost small" data-viewer="reset" data-3d>Reset view</button>
        </div>
        <p class="stage-hint" data-3d>Drag to rotate. Right-drag or two fingers to pan. Scroll or pinch to zoom.</p>` : ''}
      </div>
      <div class="detail">
        <a class="cat-badge" href="${browseHref({ cat: item.category })}" title="More ${esc(item.categoryName)}" aria-label="Category: ${esc(item.categoryName)}">${iconSVG(item.category)}</a>
        ${brandLineHTML(item)}
        <div class="rank-row">
          <span class="rarity-badge" style="--rarity:${esc(item.rarityColor)}">${iconTag(`rarity.${item.rarity}`, 'rar') || '<i></i>'}${esc(item.rarityName || 'Unconfirmed')}</span>
          ${districtHTML(item, true)}
        </div>
        <h1>${esc(item.name)}</h1>
        ${item.description ? `<p>${esc(item.description)}</p>` : ''}
        ${how ? `<div class="how">${how}</div>` : ''}
        <div class="actions" role="group" aria-label="Collection status for ${esc(store.active.name)}">
          <button type="button" class="btn" data-status="owned">Owned</button>
          <button type="button" class="btn wish" data-status="wishlist">Wishlist</button>
        </div>
        <dl class="facts">
          <dt>Price</dt><dd>${item.price != null ? iconTag(`currency.${slug(item.currency)}`, 'cur') : ''}${esc(fmtPrice(item))}</dd>
          ${set ? `<dt>Set / pack</dt><dd><a href="${browseHref({ set })}">${esc(set)}</a></dd>` : ''}
          ${item.source && !set ? `<dt>Source</dt><dd>${esc(item.source)}</dd>` : ''}
          ${item.addedIn ? `<dt>Added in</dt><dd><a href="${browseHref({ added: item.addedIn })}">Build ${esc(item.addedIn)}</a></dd>` : ''}
          ${item.added ? `<dt>Release date</dt><dd>${esc(item.added)}</dd>` : ''}
          ${(item.flags || []).filter(f => f.status !== 'none').map(f => `<dt>${esc(f.label)}</dt><dd>${esc(f.note || 'Yes')}${f.status === 'suspected' ? ' <small class="unverified">(unverified)</small>' : ''}</dd>`).join('')}
          <dt>ID</dt><dd><code>${esc(item.id)}</code></dd>
        </dl>
        ${item.tags.length ? `<div class="tags">${item.tags.filter(t => !/^build-|^only-in-/.test(t)).map(t => `<a class="tag" href="${browseHref({ q: t })}">${esc(t)}</a>`).join('')}</div>` : ''}
      </div>
    </div>
    <div class="related">
      ${sameSet.length ? `<div class="related-block"><h2>More from ${esc(set)}</h2><div class="grid">${sameSet.map(cardHTML).join('')}</div></div>` : ''}
      ${nearby.length ? `<div class="related-block"><h2>More ${esc(item.categoryName)}</h2><div class="grid">${nearby.map(cardHTML).join('')}</div></div>` : ''}
    </div>`;
  showMedia(item, hasModel ? '3d' : 'img');
  updateItemStatus(item.id);
  window.scrollTo(0, 0);
}

// <model-viewer> (glTF 2.0) is loaded on first use only, so pages without models stay light. Draco decodes out of the box;
// meshopt (tools/prepare_models.py's default) needs its decoder location set before the first element is created.
const MODEL_VIEWER_SRC = 'https://unpkg.com/@google/model-viewer@4.4.0/dist/model-viewer.min.js';
const MESHOPT_DECODER_SRC = 'https://unpkg.com/meshoptimizer@0.25.0/meshopt_decoder.js';
let modelViewerLoad = null;
function loadModelViewer() {
  return (modelViewerLoad ||= import(MODEL_VIEWER_SRC).then(async () => {
    const El = await customElements.whenDefined('model-viewer');
    El.meshoptDecoderLocation ||= MESHOPT_DECODER_SRC;
  }).catch(e => { modelViewerLoad = null; throw e; }));
}
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// mode '3d' shows the item's model; anything else (or no model) shows its image. A model that fails falls back to the image.
function showMedia(item, mode) {
  const stage = document.getElementById('stage');
  if (!stage || !item) return;
  const want3d = mode === '3d' && !!item.model;
  view.querySelectorAll('[data-media]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.media === (want3d ? '3d' : 'img'))));
  view.querySelectorAll('[data-3d]').forEach(el => { el.hidden = !want3d; });
  const img = item.thumbnailLarge || item.thumbnail;
  // The image (or glyph) shows at once, also while the viewer script loads.
  stage.innerHTML = `${iconSVG(item.category)}${img ? `<img src="${esc(img)}" alt="${esc(item.name)}">` : ''}`;
  const token = stage.dataset.mediaToken = String(Math.random());
  if (!want3d) return;
  const fail = () => {
    if (stage.dataset.mediaToken !== token || !stage.isConnected) return; // another item or mode took over meanwhile
    showMedia(item, 'img');
    toast('This 3D model could not be loaded, showing the image');
  };
  loadModelViewer().then(() => {
    if (stage.dataset.mediaToken !== token || !stage.isConnected) return;
    const rotate = view.querySelector('[data-viewer="rotate"]')?.getAttribute('aria-pressed') !== 'false';
    stage.innerHTML = `${iconSVG(item.category)}<model-viewer src="${esc(item.model)}" alt="3D model of ${esc(item.name)}"
        ${img ? `poster="${esc(img)}"` : ''} camera-controls ${rotate ? 'auto-rotate' : ''} auto-rotate-delay="1500"
        shadow-intensity="1" environment-image="neutral" interaction-prompt="none" touch-action="pan-y"></model-viewer>`;
    stage.querySelector('model-viewer').addEventListener('error', fail, { once: true });
  }, fail);
}

// Puts the camera back where it started. Lit only reacts to changed values, and dragging does not change the
// attributes, so this alternates between two spellings of the same default ("auto" = the element's default).
function resetModelView(viewer) {
  const flip = (prop, a, b) => { viewer[prop] = viewer[prop] === a ? b : a; };
  flip('cameraOrbit', 'auto auto auto', 'auto auto auto ');
  flip('cameraTarget', 'auto auto auto', 'auto auto auto ');
  flip('fieldOfView', 'auto', 'auto ');
  viewer.jumpCameraToGoal?.();
}

function updateItemStatus(id) {
  const st = store.status(id);
  view.querySelectorAll('[data-status]').forEach(b => {
    const on = b.dataset.status === st;
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('on', on);
  });
}

function goBack() {
  if (navCount > 0) history.back(); else location.hash = '#/browse';
}

// ---------- profiles page ----------

// Shrinks an uploaded picture so it fits comfortably in localStorage.
function fileToDataUrl(file, maxW, maxH) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, maxW / img.width, maxH / img.height);
      const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * s), height: Math.round(img.height * s) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('That file is not an image.'));
    img.src = URL.createObjectURL(file);
  });
}

function renderProfiles() {
  viewPage = 'profiles';
  document.title = `Collection · ${catalog.game.name || 'Cosmetics'}`;
  const p = store.active;
  const card = p.card || {};
  const profiles = store.profiles;
  const ownedItems = p.owned.map(id => catalog.byId.get(id)).filter(Boolean);
  const wishItems = p.wishlist.map(id => catalog.byId.get(id)).filter(Boolean);
  const ownedSet = new Set(p.owned);
  const titleNames = [...new Set(catalog.items.filter(i => i.category === 'player-card' && !/^Title \(\d+\)$/.test(i.name)).map(i => i.name))];

  const progress = catalog.categories.map(c => {
    const total = catalog.catCounts.get(c.id) || 0;
    const owned = catalog.items.filter(i => i.category === c.id && ownedSet.has(i.id)).length;
    const pct = total ? Math.round((owned / total) * 100) : 0;
    return `<div class="progress-row">
      <div class="progress-label"><span>${esc(c.short)}</span><span>${owned} / ${total}</span></div>
      <div class="bar" role="progressbar" aria-label="${esc(c.short)} progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
    </div>`;
  }).join('');

  const itemRow = (it, kind) => `
    <li class="list-row">
      <a href="#/item/${encodeURIComponent(it.id)}" class="list-item">
        <span class="mini">${iconSVG(it.category)}</span>
        <span><strong>${esc(it.name)}</strong><small>${esc(it.categoryName)} · ${esc(it.rarityName)}${it.price != null ? ' · ' + esc(fmtPrice(it)) : ''}</small></span>
      </a>
      <div class="row-actions">
        ${kind === 'wishlist' ? `<button type="button" class="btn ghost small" data-act="mark-owned" data-id="${esc(it.id)}">Mark owned</button>` : ''}
        <button type="button" class="btn ghost small" data-act="remove" data-id="${esc(it.id)}">Remove</button>
      </div>
    </li>`;

  view.innerHTML = `
    <section class="profiles">
      <h1 class="script-title">Collection</h1>
      <div class="card-editor">
        <div class="card-preview">${ripCardHTML(p, 'large')}</div>
        <div class="card-form">
          <label class="field"><span>Name</span><input id="c-name" type="text" maxlength="24" value="${esc(p.name)}"></label>
          <label class="field"><span>Title</span><input id="c-title" type="text" maxlength="32" list="title-list" value="${esc(card.title || '')}" placeholder="Pick or type a title"></label>
          <datalist id="title-list">${titleNames.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
          <div class="field"><span>Avatar</span>
            <div class="row"><label class="btn ghost small">Upload<input type="file" accept="image/*" id="c-avatar" hidden></label>
            ${card.avatar ? '<button type="button" class="btn ghost small" data-act="clear-avatar">Remove</button>' : ''}</div></div>
          <div class="field"><span>Background</span>
            <div class="row swatches">${Object.entries(BANNERS).map(([k, v]) => `<button type="button" class="swatch" data-banner="${k}" style="background:${v}" aria-label="${k} background" aria-pressed="${card.banner === k}"></button>`).join('')}
            <label class="btn ghost small">Upload<input type="file" accept="image/*" id="c-banner" hidden></label></div></div>
        </div>
      </div>
      <div class="profile-actions">
        <button type="button" class="btn ghost" data-act="new">New profile</button>
        <button type="button" class="btn ghost" data-act="export">Export</button>
        <label class="btn ghost">Import<input type="file" accept="application/json,.json" id="import-file" hidden></label>
        <button type="button" class="btn ghost danger" data-act="delete" ${profiles.length < 2 ? 'disabled' : ''}>Delete profile</button>
      </div>
      <p class="muted">${ownedItems.length} owned · ${wishItems.length} on wishlist · ${catalog.items.length.toLocaleString()} in catalog</p>
      <div><h2>Collection progress</h2><div class="progress-list">${progress}</div></div>
      <div class="two-col">
        <div><h2>Owned <span class="count-pill">${ownedItems.length}</span></h2>
          ${ownedItems.length ? `<ul class="list">${ownedItems.map(it => itemRow(it, 'owned')).join('')}</ul>` : '<p class="muted">Nothing owned yet. Open an item and press Owned.</p>'}</div>
        <div><h2>Wishlist <span class="count-pill">${wishItems.length}</span></h2>
          ${wishItems.length ? `<ul class="list">${wishItems.map(it => itemRow(it, 'wishlist')).join('')}</ul>` : '<p class="muted">Your wishlist is empty. Open an item and press Wishlist.</p>'}</div>
      </div>
    </section>`;
}

function handleProfileAction(act, id) {
  const p = store.active;
  switch (act) {
    case 'new': { const name = prompt('Name for the new profile', ''); if (name !== null) { store.createProfile(name); toast('Profile created'); } break; }
    case 'delete':
      if (confirm(`Delete the profile "${p.name}"? This cannot be undone.`)) { store.deleteProfile(p.id); toast('Profile deleted'); }
      break;
    case 'export': {
      const blob = new Blob([store.exportActive()], { type: 'application/json' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${p.name.replace(/[^\w-]+/g, '_') || 'profile'}.json` });
      a.click(); URL.revokeObjectURL(a.href);
      break;
    }
    case 'clear-avatar': store.updateCard(p.id, { avatar: '' }); break;
    case 'remove': store.setStatus(id, 'none'); toast('Removed'); break;
    case 'mark-owned': store.setStatus(id, 'owned'); toast('Marked as owned'); break;
  }
}

// ---------- wiring ----------

const typing = el => el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);

function wireEvents() {
  ripBtn.addEventListener('click', e => { e.stopPropagation(); toggleRipMenu(); });

  // Phones: the search field opens from a magnifier button instead of sitting on the bar.
  const topbar = document.querySelector('.topbar');
  const searchBtn = document.getElementById('search-toggle');
  searchBtn.addEventListener('click', () => {
    const open = !topbar.classList.contains('search-open');
    topbar.classList.toggle('search-open', open);
    searchBtn.setAttribute('aria-expanded', String(open));
    if (open) document.getElementById('nav-search').focus();
  });
  ripMenu.addEventListener('click', e => {
    const sw = e.target.closest('[data-switch]');
    if (sw) { store.setActive(sw.dataset.switch); toggleRipMenu(false); toast(`Switched to ${store.active.name}`); return; }
    if (e.target.closest('[data-rip="new"]')) {
      const name = prompt('Name for the new profile', '');
      if (name !== null) { store.createProfile(name); location.hash = '#/profiles'; }
    }
  });
  // Images served from the private bucket may be missing: icons fall back to their text (or vanish), logos fall back to the name.
  document.addEventListener('error', e => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement)) return;
    const logoHost = img.closest('.brand-chip, .brand-line');
    if (logoHost) { logoHost.classList.remove('has-logo'); img.remove(); }
    else if (img.classList.contains('uic')) img.dataset.fallback ? img.replaceWith(img.dataset.fallback) : img.remove();
  }, true);
  document.addEventListener('click', e => { if (!ripMenu.hidden && !e.target.closest('#rip-menu, #rip')) toggleRipMenu(false); });

  // The top-bar search box drives the same filter state (and URL) as everything else.
  let timer;
  navSearch.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (route().page !== 'browse') { location.hash = browseHref({ q: navSearch.value }); return; }
      filters.search = navSearch.value;
      applyFilters();
    }, 150);
  });
  document.getElementById('nav-search-form').addEventListener('submit', e => {
    e.preventDefault();
    if (route().page === 'browse') return;
    // Searching from a section's item page stays inside that section; from home or the collection it is global.
    const r = route();
    const item = r.page === 'item' ? catalog.items.find(i => i.id === r.arg) : null;
    const section = item ? groupOf(item.category) : '';
    location.hash = browseHref({ q: navSearch.value, ...(section && section !== 'other' ? { group: section } : {}) });
  });

  view.addEventListener('submit', e => {
    if (e.target.id !== 'home-search') return;
    e.preventDefault();
    const q = document.getElementById('home-q').value.trim();
    location.hash = browseHref(q ? { q } : {});
  });

  view.addEventListener('input', e => {
    if (e.target.id !== 'f-cols') return;
    browseLayout.cols = Number(e.target.value);
    saveLayout(); applyLayout();
  });

  view.addEventListener('click', e => {
    const bp = e.target.closest('[data-brand-pick]');
    if (bp) {
      const set = filters.sel.brand, v = bp.dataset.brandPick;
      if (set.has(v)) set.delete(v); else set.add(v);
      applyFilters(); return;
    }
    const sub = e.target.closest('[data-sub]');
    if (sub) {
      const set = filters.sel[sub.dataset.sub];
      const on = set.has(sub.dataset.val);
      set.clear();
      if (!on) set.add(sub.dataset.val);
      applyFilters(); return;
    }
    const vt = e.target.closest('.view-toggle [data-view]');
    if (vt) { browseLayout.view = vt.dataset.view; saveLayout(); applyLayout(); return; }
    const grp = e.target.closest('[data-group]');
    if (grp) { filters.group = grp.dataset.group; filters.category = 'all'; clearTabFacets(); applyFilters(); return; }
    const tab = e.target.closest('[data-cat]');
    if (tab) { filters.category = tab.dataset.cat; clearTabFacets(); applyFilters(); return; }

    const chip = e.target.closest('[data-chip]');
    if (chip) {
      if (chip.dataset.chip === 'q') { filters.search = ''; navSearch.value = ''; }
      else filters.sel[chip.dataset.chip].delete(chip.dataset.val);
      applyFilters(); return;
    }

    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'clear-filters') { filters = { ...emptyFilters(), sort: filters.sort }; navSearch.value = ''; applyFilters(); return; }
    if (action === 'open-filters') { document.body.classList.add('filters-open'); return; }
    if (action === 'close-filters') { document.body.classList.remove('filters-open'); return; }
    if (action === 'back') { goBack(); return; }

    const bn = e.target.closest('[data-banner]');
    if (bn) { store.updateCard(store.active.id, { banner: bn.dataset.banner }); return; }

    const st = e.target.closest('[data-status]');
    if (st) {
      const id = route().arg;
      const result = store.toggle(id, st.dataset.status);
      toast(`${catalog.byId.get(id).name}: ${statusLabel(result)}`);
      return;
    }
    const media = e.target.closest('[data-media]');
    if (media) { showMedia(catalog.byId.get(route().arg), media.dataset.media); return; }
    const vb = e.target.closest('[data-viewer]');
    if (vb) {
      const viewer = view.querySelector('model-viewer');
      if (!viewer) return;
      if (vb.dataset.viewer === 'reset') resetModelView(viewer);
      if (vb.dataset.viewer === 'rotate') { viewer.autoRotate = !viewer.autoRotate; vb.setAttribute('aria-pressed', String(viewer.autoRotate)); }
      return;
    }
    const act = e.target.closest('[data-act]');
    if (act) handleProfileAction(act.dataset.act, act.dataset.id);
  });

  view.addEventListener('change', async e => {
    const t = e.target;
    if (t.id === 'f-sort') { filters.sort = t.value; applyFilters(); return; }
    if (t.dataset.facet) {
      const set = filters.sel[t.dataset.facet];
      if (t.checked) set.add(t.value); else set.delete(t.value);
      applyFilters(); return;
    }
    if (t.id === 'c-name') { if (t.value.trim()) store.renameProfile(store.active.id, t.value); return; }
    if (t.id === 'c-title') { store.updateCard(store.active.id, { title: t.value.trim() }); return; }
    if (t.id === 'c-avatar' || t.id === 'c-banner') {
      const file = t.files[0];
      if (!file) return;
      try {
        const url = t.id === 'c-avatar' ? await fileToDataUrl(file, 160, 160) : await fileToDataUrl(file, 720, 180);
        store.updateCard(store.active.id, t.id === 'c-avatar' ? { avatar: url } : { banner: url });
      } catch (err) { toast(err.message); }
      return;
    }
    if (t.id === 'import-file') {
      const file = t.files[0];
      if (!file) return;
      try { toast(`Imported "${store.importProfile(await file.text()).name}"`); }
      catch (err) { alert(`Import failed: ${err.message}`); }
      t.value = '';
    }
  });

  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/' && !typing(e.target)) { e.preventDefault(); navSearch.focus(); navSearch.select(); return; }
    if (e.key === 'Escape') {
      if (!ripMenu.hidden) { toggleRipMenu(false); ripBtn.focus(); return; }
      if (document.body.classList.contains('filters-open')) { document.body.classList.remove('filters-open'); return; }
      if (typing(e.target)) { e.target.blur(); return; }
      if (route().page === 'item') goBack();
      return;
    }
    if (typing(e.target) || route().page !== 'browse') return;
    if (e.key === 'q' || e.key === 'Q') cycleCategory(-1);
    if (e.key === 'e' || e.key === 'E') cycleCategory(1);
  });

  window.addEventListener('hashchange', () => { navCount++; render(); });
  store.subscribe(() => {
    renderRip();
    const { page, arg } = route();
    if (page === 'item') updateItemStatus(arg);
    else if (page === 'profiles') renderProfiles();
    else if (page === 'browse') updateBrowse();
    else renderHome();
  });
}

async function init() {
  try {
    catalog = await loadCatalog();
  } catch (err) {
    view.innerHTML = `<div class="notice"><strong>Could not load the catalog.</strong> ${esc(err.message)}
      <p>Serve this folder over HTTP (for example <code>python3 -m http.server</code>) rather than opening the file directly.</p></div>`;
    return;
  }
  const name = catalog.game.name || 'Cosmetics';
  document.getElementById('brand').textContent = name;
  navSearch.placeholder = `Search ${catalog.items.length.toLocaleString()} items`;

  wireEvents();
  renderRip();
  render();
  startWobble();
}

init();
