import {
  loadCatalog, GROUPS, groupOf, queryItems, facetCounts, facetValues, FACETS, SORTS,
  emptyFilters, filtersFromParams, filtersToParams, activeFilterCount,
} from './catalog.js';
import { ProfileStore } from './store.js';
import { iconSVG } from './icons.js';

const store = new ProfileStore();
const view = document.getElementById('view');
const profileSelect = document.getElementById('profile-select');
const navSearch = document.getElementById('nav-search');
const toastEl = document.getElementById('toast');

let catalog = null;
let filters = emptyFilters();
let toastTimer = null;
let viewPage = null;       // which page's markup is in #view
let navCount = 0;          // in-app navigations, so "Back" knows whether history.back() stays on the site
let browseState = null;    // {items, shown, observer} for the grid currently on screen
let savedBrowse = null;    // {hash, y, shown} to restore when coming back from an item
let lastBrowseHash = '#/';

const CHUNK = 60;          // cards appended per infinite-scroll step
const ctx = { statusOf: id => store.status(id) };
const setFacet = FACETS.find(f => f.key === 'set');

// ---------- helpers ----------

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const fmtPrice = it => it.price == null ? '—' : `${it.price.toLocaleString()}${it.currency ? ' ' + it.currency : ''}`;
const safeUrl = u => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const hostOf = u => { try { return new URL(u, location.href).hostname.replace(/^www\./, ''); } catch { return u; } };
const statusLabel = st => ({ owned: 'Owned', wishlist: 'Wishlist', none: 'Not owned' })[st];
const browseHref = params => '#/' + (params ? '?' + new URLSearchParams(params) : '');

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
}, true);

// ---------- routing ----------

function route() {
  const raw = location.hash.replace(/^#/, '');
  const [path, query = ''] = raw.split('?');
  const [page = '', ...rest] = path.replace(/^\//, '').split('/');
  return { page: page || 'browse', arg: decodeURIComponent(rest.join('/')), params: new URLSearchParams(query) };
}

function render() {
  const { page, arg, params } = route();
  document.querySelectorAll('[data-nav]').forEach(a => {
    const active = a.dataset.nav === (page === 'profiles' ? 'profiles' : 'browse');
    a.classList.toggle('active', active);
    a.toggleAttribute('aria-current', active);
  });
  document.body.classList.remove('filters-open');
  if (viewPage === 'browse' && (page === 'profiles' || page === 'item')) leaveBrowse();
  if (page === 'profiles' || page === 'item') navSearch.value = '';

  if (page === 'profiles') renderProfiles();
  else if (page === 'item' && arg) renderItem(arg);
  else {
    filters = filtersFromParams(params);
    navSearch.value = filters.search;
    renderBrowse();
  }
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
  const hash = '#/' + (p ? '?' + p : '');
  lastBrowseHash = hash;
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

// ---------- browse ----------

function renderBrowse() {
  lastBrowseHash = location.hash || '#/';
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
          <div class="toolbar">
            <button type="button" class="btn ghost filter-toggle" data-action="open-filters">Filters <span id="filter-badge"></span></button>
            <span class="count" id="b-count" aria-live="polite"></span>
            <label class="sort">
              <span class="muted">Sort</span>
              <select id="f-sort">${Object.entries(SORTS).map(([k, s]) => `<option value="${k}">${esc(s.label)}</option>`).join('')}</select>
            </label>
          </div>
          <div class="chips" id="chips"></div>
          <div class="grid-box">
            <div id="grid" class="grid"></div>
            <div id="sentinel" class="sentinel"></div>
          </div>
        </section>
      </div>`;
    buildFilterPanels();
    buildCatTabs();
  }
  updateBrowse();
}

// Two rows: group pills (Board, Apparel, ...) then icon tabs for the categories in that group.
function buildCatTabs() {
  const g = filters.category !== 'all' ? groupOf(filters.category) : filters.group;
  const groups = [{ id: 'all', name: 'All' }, ...GROUPS];
  document.getElementById('group-tabs').innerHTML = groups.map(x => {
    const n = x.id === 'all' ? catalog.items.length : catalog.items.filter(i => groupOf(i.category) === x.id).length;
    return `<button type="button" role="tab" class="group-tab" data-group="${x.id}" aria-selected="${x.id === g}">${esc(x.name)} <small>${n.toLocaleString()}</small></button>`;
  }).join('');
  const cats = g === 'all' ? catalog.categories : catalog.categories.filter(c => groupOf(c.id) === g);
  const tabs = [{ id: 'all', short: 'All' }, ...cats];
  document.getElementById('cat-tabs').innerHTML = tabs.map(c => {
    const n = c.id === 'all' ? (g === 'all' ? catalog.items.length : catalog.items.filter(i => groupOf(i.category) === g).length) : (catalog.catCounts.get(c.id) || 0);
    return `<button type="button" role="tab" class="cat-tab" data-cat="${esc(c.id)}" title="${esc(c.short)} (${n})" aria-label="${esc(c.short)}, ${n} items">
      ${iconSVG(c.id === 'all' ? (g === 'all' ? 'all' : cats[0].id) : c.id)}<span class="cat-label">${esc(c.short)}</span></button>`;
  }).join('');
  document.getElementById('cat-tabs').dataset.group = g;
}

// One panel per facet that has at least two possible values.
function buildFilterPanels() {
  const html = FACETS.map(fc => {
    const vals = facetValues(catalog.items, fc, ctx, catalog);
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
  const items = queryItems(catalog.items, filters, ctx);
  const counts = facetCounts(catalog.items, filters, ctx);

  const catName = filters.category === 'all' ? (filters.group === 'all' ? 'Cosmetics' : GROUPS.find(g => g.id === filters.group)?.name || 'Cosmetics') : catalog.categories.find(c => c.id === filters.category)?.short || 'Cosmetics';
  document.getElementById('b-title').textContent = catName;
  document.title = `${catName} · ${catalog.game.name || 'Cosmetics'}`;
  document.getElementById('b-meta').textContent = `${catalog.items.length.toLocaleString()} items in the catalog`;
  document.getElementById('b-count').textContent = `${items.length.toLocaleString()} item${items.length === 1 ? '' : 's'}`;
  document.getElementById('f-sort').value = filters.sort;
  const pn = document.getElementById('f-profile-name');
  if (pn) pn.textContent = `· ${store.active.name}`;
  const n = activeFilterCount(filters);
  document.getElementById('filter-badge').textContent = n ? `(${n})` : '';

  const curGroup = filters.category !== 'all' ? groupOf(filters.category) : filters.group;
  if (document.getElementById('cat-tabs').dataset.group !== curGroup) buildCatTabs();
  document.querySelectorAll('.group-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.group === curGroup)));
  document.querySelectorAll('.cat-tab').forEach(b => {
    const on = b.dataset.cat === filters.category;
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

  startGrid(items);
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
  return `<a class="card" href="#/item/${encodeURIComponent(it.id)}" style="--gem:${esc(it.rarityColor)}"
      aria-label="${esc(it.name)}, ${esc(it.categoryName)}${st !== 'none' ? ', ' + statusLabel(st) : ''}">
    <div class="art">${artHTML(it)}</div>
    <div class="strip"><span class="name">${esc(it.name)}</span><i class="gem" title="${esc(it.rarityName)}"></i></div>
    ${st !== 'none' ? `<span class="corner ${st}" aria-hidden="true">${st === 'owned' ? '✓' : '★'}</span>` : ''}
  </a>`;
}

// Filter changes keep the URL in sync so any filtered view can be shared or bookmarked.
function applyFilters() { syncUrl(); updateBrowse(); }

function cycleCategory(dir) {
  const ids = [...document.querySelectorAll('.cat-tab')].map(b => b.dataset.cat);
  const i = Math.max(0, ids.indexOf(filters.category));
  filters.category = ids[(i + dir + ids.length) % ids.length];
  applyFilters();
}

// ---------- item page ----------

function renderItem(id) {
  const item = catalog.byId.get(id);
  if (!item) { toast('That item no longer exists'); location.hash = '#/'; return; }
  viewPage = 'item';
  document.title = `${item.name} · ${catalog.game.name || 'Cosmetics'}`;
  const hasModel = !!item.model;
  const set = setFacet.get(item)[0] || '';
  const sameCat = catalog.items.filter(i => i.category === item.category).sort((a, b) => a.name.localeCompare(b.name));
  const at = sameCat.findIndex(i => i.id === item.id);
  const nearby = sameCat.filter((_, i) => Math.abs(i - at) <= 6 && i !== at);
  const sameSet = set ? catalog.items.filter(i => i.id !== item.id && setFacet.get(i)[0] === set).slice(0, 18) : [];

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
          <button type="button" class="btn ghost small" data-viewer="rotate" aria-pressed="true">Auto-rotate</button>
          <button type="button" class="btn ghost small" data-viewer="reset">Reset view</button>
        </div>` : ''}
      </div>
      <div class="detail">
        <div class="brand-line">${esc(item.brand || catalog.game.name || '')}</div>
        <span class="rarity-badge" style="background:color-mix(in srgb, ${esc(item.rarityColor)} 55%, #fff)"><i></i>${esc(item.rarityName || 'Unconfirmed')}</span>
        <p class="cat"><a href="${browseHref({ cat: item.category })}">${esc(item.categoryName)}</a></p>
        <h1>${esc(item.name)}</h1>
        ${item.description ? `<p>${esc(item.description)}</p>` : ''}
        <div class="actions" role="group" aria-label="Collection status for ${esc(store.active.name)}">
          <button type="button" class="btn" data-status="owned">Owned</button>
          <button type="button" class="btn wish" data-status="wishlist">Wishlist</button>
        </div>
        <dl class="facts">
          <dt>Price</dt><dd>${esc(fmtPrice(item))}</dd>
          ${set ? `<dt>Set / pack</dt><dd><a href="${browseHref({ set })}">${esc(set)}</a></dd>` : ''}
          ${item.source && !set ? `<dt>Source</dt><dd>${esc(item.source)}</dd>` : ''}
          ${item.gameBuilds?.length ? `<dt>Game builds</dt><dd>${esc(item.gameBuilds.join(', '))}</dd>` : ''}
          ${item.added ? `<dt>Added</dt><dd>${esc(item.added)}</dd>` : ''}
          ${item.nameSource === 'path' ? '<dt>Name</dt><dd>Guessed from the game’s file path</dd>' : ''}
          ${safeUrl(item.sourceUrl) ? `<dt>Reference</dt><dd><a href="${esc(safeUrl(item.sourceUrl))}" target="_blank" rel="noopener noreferrer">${esc(hostOf(item.sourceUrl))}</a></dd>` : ''}
          <dt>ID</dt><dd><code>${esc(item.id)}</code></dd>
        </dl>
        ${item.tags.length ? `<div class="tags">${item.tags.map(t => `<a class="tag" href="${browseHref({ q: t })}">${esc(t)}</a>`).join('')}</div>` : ''}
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

function showMedia(item, mode) {
  const stage = document.getElementById('stage');
  if (!stage) return;
  view.querySelectorAll('[data-media]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.media === mode)));
  if (mode === '3d' && item.model) {
    const poster = item.thumbnailLarge || item.thumbnail || '';
    stage.innerHTML = `${iconSVG(item.category)}<model-viewer src="${esc(item.model)}" alt="3D model of ${esc(item.name)}"
        ${poster ? `poster="${esc(poster)}"` : ''} camera-controls auto-rotate shadow-intensity="1" environment-image="neutral"
        touch-action="pan-y"></model-viewer><p class="viewer-error" hidden>This model could not be loaded.</p>`;
    stage.querySelector('model-viewer').addEventListener('error', () => { stage.querySelector('.viewer-error').hidden = false; });
  } else {
    const img = item.thumbnailLarge || item.thumbnail;
    stage.innerHTML = `${iconSVG(item.category)}${img ? `<img src="${esc(img)}" alt="${esc(item.name)}">` : ''}`;
  }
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
  if (navCount > 0) history.back(); else location.hash = '#/';
}

// ---------- profiles page ----------

function renderProfiles() {
  viewPage = 'profiles';
  document.title = `Collection · ${catalog.game.name || 'Cosmetics'}`;
  const p = store.active;
  const profiles = store.profiles;
  const ownedItems = p.owned.map(id => catalog.byId.get(id)).filter(Boolean);
  const wishItems = p.wishlist.map(id => catalog.byId.get(id)).filter(Boolean);
  const ownedSet = new Set(p.owned);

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
      <div class="profile-head">
        <div>
          <h1 class="script-title">${esc(p.name)}</h1>
          <p class="muted">${ownedItems.length} owned · ${wishItems.length} on wishlist · ${catalog.items.length.toLocaleString()} in catalog</p>
        </div>
        <div class="profile-actions">
          <button type="button" class="btn ghost" data-act="rename">Rename</button>
          <button type="button" class="btn ghost" data-act="new">New profile</button>
          <button type="button" class="btn ghost" data-act="export">Export</button>
          <label class="btn ghost">Import<input type="file" accept="application/json,.json" id="import-file" hidden></label>
          <button type="button" class="btn ghost danger" data-act="delete" ${profiles.length < 2 ? 'disabled' : ''}>Delete</button>
        </div>
      </div>
      <div><h2>Collection progress</h2><div class="progress-list">${progress}</div></div>
      <div class="two-col">
        <div><h2>Owned <span class="count-pill">${ownedItems.length}</span></h2>
          ${ownedItems.length ? `<ul class="list">${ownedItems.map(it => itemRow(it, 'owned')).join('')}</ul>` : '<p class="muted">Nothing owned yet. Open an item and press Owned.</p>'}</div>
        <div><h2>Wishlist <span class="count-pill">${wishItems.length}</span></h2>
          ${wishItems.length ? `<ul class="list">${wishItems.map(it => itemRow(it, 'wishlist')).join('')}</ul>` : '<p class="muted">Your wishlist is empty. Open an item and press Wishlist.</p>'}</div>
      </div>
      <div><h2>Profiles</h2>
        <ul class="list">${profiles.map(pr => `
          <li class="list-row">
            <span class="profile-name">${esc(pr.name)}${pr.id === p.id ? ' (active)' : ''}<small>${pr.owned.length} owned · ${pr.wishlist.length} wishlist</small></span>
            ${pr.id === p.id ? '' : `<button type="button" class="btn ghost small" data-act="switch" data-id="${esc(pr.id)}">Switch</button>`}
          </li>`).join('')}</ul></div>
    </section>`;
  window.scrollTo(0, 0);
}

function handleProfileAction(act, id) {
  const p = store.active;
  switch (act) {
    case 'rename': { const name = prompt('Profile name', p.name); if (name && name.trim()) store.renameProfile(p.id, name); break; }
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
    case 'switch': store.setActive(id); toast(`Switched to ${store.active.name}`); break;
    case 'remove': store.setStatus(id, 'none'); toast('Removed'); break;
    case 'mark-owned': store.setStatus(id, 'owned'); toast('Marked as owned'); break;
  }
}

// ---------- wiring ----------

function renderProfileSelect() {
  profileSelect.innerHTML = store.profiles
    .map(p => `<option value="${esc(p.id)}" ${p.id === store.active.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
}

const typing = el => el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);

function wireEvents() {
  profileSelect.addEventListener('change', () => store.setActive(profileSelect.value));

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
    if (route().page !== 'browse') location.hash = browseHref({ q: navSearch.value });
  });

  view.addEventListener('click', e => {
    const grp = e.target.closest('[data-group]');
    if (grp) { filters.group = grp.dataset.group; filters.category = 'all'; applyFilters(); return; }
    const tab = e.target.closest('[data-cat]');
    if (tab) { filters.category = tab.dataset.cat; applyFilters(); return; }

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
      if (vb.dataset.viewer === 'reset') viewer.jumpCameraToGoal?.();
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
    renderProfileSelect();
    const { page, arg } = route();
    if (page === 'item') updateItemStatus(arg);
    else if (page === 'profiles') renderProfiles();
    else updateBrowse();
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
  document.title = `${name} · ${catalog.game.subtitle || 'Cosmetics Catalog'}`;
  navSearch.placeholder = `Search ${catalog.items.length.toLocaleString()} items`;

  wireEvents();
  renderProfileSelect();
  render();
}

init();
