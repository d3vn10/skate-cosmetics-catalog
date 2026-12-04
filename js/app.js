import { loadCatalog, queryItems, SORTS } from './catalog.js';
import { ProfileStore } from './store.js';

const store = new ProfileStore();
const view = document.getElementById('view');
const modal = document.getElementById('modal');
const profileSelect = document.getElementById('profile-select');
const toastEl = document.getElementById('toast');

let catalog = null;
let modalId = null;
let lastFocus = null;
let toastTimer = null;
let viewPage = null; // which page's markup is currently in #view

const filters = {
  search: '',
  category: 'all',
  rarity: 'all',
  status: 'all',
  art: 'all',
  minPrice: '',
  maxPrice: '',
  tags: new Set(),
  sort: 'name',
};

// ---------- helpers ----------

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const hueOf = str => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

const initialsOf = name => name.split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase();

const fmtPrice = it => it.price == null
  ? '—'
  : `${it.price.toLocaleString()}${it.currency ? ' ' + it.currency : ''}`;

// Only http(s) links from the manifest are rendered.
const safeUrl = u => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const hostOf = u => { try { return new URL(u, location.href).hostname.replace(/^www\./, ''); } catch { return u; } };

const statusLabel = st => ({ owned: 'Owned', wishlist: 'Wishlist', none: 'Not owned' })[st];

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
}

function placeholderHTML(id, name, extraClass = '') {
  return `<div class="placeholder ${extraClass}" style="--ph-hue:${hueOf(id)}" aria-hidden="true">
    <span>${esc(initialsOf(name))}</span></div>`;
}

// Missing images (e.g. thumbnails not exported yet) swap to a generated placeholder.
function onImgError(e) {
  const img = e.target;
  if (img.tagName !== 'IMG' || !img.dataset.seed) return;
  const wrap = document.createElement('div');
  wrap.innerHTML = placeholderHTML(img.dataset.seed, img.dataset.name || '', img.dataset.phClass || '');
  img.replaceWith(wrap.firstElementChild);
}

function imgHTML(item, src, { cls = '', phClass = '', eager = false } = {}) {
  if (!src) return placeholderHTML(item.id, item.name, phClass);
  return `<img src="${esc(src)}" alt="${esc(item.name)}" class="${cls}"
    ${eager ? '' : 'loading="lazy"'} data-seed="${esc(item.id)}" data-name="${esc(item.name)}"
    data-ph-class="${esc(phClass)}">`;
}

// ---------- routing ----------

function route() {
  const [page = 'browse', ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  return { page: page || 'browse', arg: rest.join('/') };
}

function render() {
  const { page, arg } = route();
  document.querySelectorAll('[data-nav]').forEach(a => {
    const active = a.dataset.nav === (page === 'profiles' ? 'profiles' : 'browse');
    a.classList.toggle('active', active);
    a.toggleAttribute('aria-current', active);
  });

  if (page === 'profiles') renderProfiles();
  else renderBrowse();

  if (page === 'item' && arg) openModal(arg);
  else hideModal();
}

// ---------- browse page ----------

function renderBrowse() {
  if (viewPage !== 'browse') {
    viewPage = 'browse';
    view.innerHTML = `
      <div class="browse">
        <aside class="filters" aria-label="Filters">
          <h2 class="filters-title">Filters</h2>

          <div class="field">
            <label for="f-search">Search</label>
            <input id="f-search" type="search" placeholder="Name, id or tag" autocomplete="off">
          </div>

          <div class="field">
            <label for="f-status">Status for <strong id="f-profile-name"></strong></label>
            <select id="f-status">
              <option value="all">Any</option>
              <option value="owned">Owned</option>
              <option value="wishlist">Wishlist</option>
              <option value="none">Not owned</option>
            </select>
          </div>

          <div class="field">
            <label for="f-art">Art</label>
            <select id="f-art">
              <option value="all">Any</option>
              <option value="has">Has art</option>
              <option value="missing">Missing art</option>
            </select>
          </div>

          <div class="field">
            <label for="f-rarity">Rarity</label>
            <select id="f-rarity">
              <option value="all">Any</option>
              ${catalog.rarities.map(r => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('')}
            </select>
          </div>

          <div class="field">
            <span class="label">Price</span>
            <div class="row">
              <input id="f-min" type="number" min="0" placeholder="Min" aria-label="Minimum price">
              <input id="f-max" type="number" min="0" placeholder="Max" aria-label="Maximum price">
            </div>
          </div>

          ${catalog.tags.length ? `
          <fieldset class="field">
            <legend>Tags <small>(must match all)</small></legend>
            <div class="chip-list">
              ${catalog.tags.map(t => `
                <label class="chip"><input type="checkbox" data-tag="${esc(t)}"><span>${esc(t)}</span></label>
              `).join('')}
            </div>
          </fieldset>` : ''}

          <div class="field">
            <label for="f-sort">Sort by</label>
            <select id="f-sort">
              ${Object.entries(SORTS).map(([k, s]) => `<option value="${k}">${esc(s.label)}</option>`).join('')}
            </select>
          </div>

          <button id="f-reset" class="ghost" type="button">Reset filters</button>
        </aside>

        <section class="catalog" aria-label="Cosmetics">
          <div id="cat-tabs" class="tabs" role="tablist" aria-label="Categories"></div>
          <div class="result-meta" id="result-count" aria-live="polite"></div>
          <div id="grid" class="grid"></div>
        </section>
      </div>`;
  }
  syncFilterControls();
  renderGrid();
}

function syncFilterControls() {
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  set('f-search', filters.search);
  set('f-status', filters.status);
  set('f-art', filters.art);
  set('f-rarity', filters.rarity);
  set('f-min', filters.minPrice);
  set('f-max', filters.maxPrice);
  set('f-sort', filters.sort);
  document.getElementById('f-profile-name').textContent = store.active.name;
  document.querySelectorAll('[data-tag]').forEach(cb => { cb.checked = filters.tags.has(cb.dataset.tag); });
}

function renderGrid() {
  if (viewPage !== 'browse') return;
  const tabs = [{ id: 'all', name: 'All' }, ...catalog.categories];
  const countFor = id => id === 'all'
    ? catalog.items.length
    : catalog.items.filter(i => i.category === id).length;

  document.getElementById('cat-tabs').innerHTML = tabs.map(c => `
    <button type="button" role="tab" class="tab" data-cat="${esc(c.id)}"
      aria-selected="${filters.category === c.id}">
      ${esc(c.name)} <span class="count">${countFor(c.id)}</span>
    </button>`).join('');

  const items = queryItems(catalog.items, filters, id => store.status(id));
  document.getElementById('result-count').textContent =
    `${items.length} of ${catalog.items.length} items`;

  document.getElementById('grid').innerHTML = items.length
    ? items.map(cardHTML).join('')
    : `<div class="empty">No items match these filters.
         <button type="button" class="ghost" data-action="reset-filters">Reset filters</button></div>`;
}

function cardHTML(it) {
  const st = store.status(it.id);
  return `
    <article class="card" data-id="${esc(it.id)}" tabindex="0" role="button"
      aria-label="${esc(it.name)}, ${esc(it.rarityName)}, ${esc(fmtPrice(it))}">
      <div class="thumb" style="--rarity:${esc(it.rarityColor)}">
        ${imgHTML(it, it.thumbnail, { cls: 'thumb-img' })}
        ${st !== 'none' ? `<span class="badge ${st}">${statusLabel(st)}</span>` : ''}
        ${it.hasArt ? '' : '<span class="badge no-art">No art yet</span>'}
      </div>
      <div class="card-body">
        <div class="card-title">${esc(it.name)}</div>
        <div class="card-meta">
          <span class="rarity" style="color:${esc(it.rarityColor)}">${esc(it.rarityName)}</span>
          <span class="price">${esc(fmtPrice(it))}</span>
        </div>
      </div>
    </article>`;
}

function resetFilters() {
  Object.assign(filters, { search: '', category: 'all', rarity: 'all', status: 'all', art: 'all', minPrice: '', maxPrice: '', sort: 'name' });
  filters.tags.clear();
  syncFilterControls();
  renderGrid();
}

// ---------- item modal ----------

function openModal(id) {
  if (modalId === id && !modal.hidden) { updateModalStatus(); return; }
  const item = catalog.byId.get(id);
  if (!item) {
    toast('That item no longer exists');
    location.hash = '#/';
    return;
  }

  if (modal.hidden) lastFocus = document.activeElement;
  modalId = id;
  const hasModel = !!item.model;

  modal.innerHTML = `
    <div class="modal-backdrop" data-close></div>
    <div class="modal-panel" role="dialog" aria-modal="true" aria-labelledby="m-title">
      <button class="close" type="button" data-close aria-label="Close">×</button>

      <div class="modal-media">
        ${hasModel ? `
          <div class="media-tabs" role="group" aria-label="View mode">
            <button type="button" data-media="3d" aria-pressed="true">3D</button>
            <button type="button" data-media="img" aria-pressed="false">Image</button>
          </div>` : ''}
        <div class="media-stage" id="media-stage"></div>
        ${hasModel ? `
          <div class="viewer-tools">
            <button type="button" data-viewer="rotate" aria-pressed="true">Auto-rotate</button>
            <button type="button" data-viewer="reset">Reset view</button>
          </div>` : ''}
      </div>

      <div class="modal-info">
        <p class="eyebrow">${esc(item.categoryName)}</p>
        <h2 id="m-title">${esc(item.name)}</h2>
        <p class="rarity" style="color:${esc(item.rarityColor)}">${esc(item.rarityName)}</p>
        ${item.description ? `<p class="desc">${esc(item.description)}</p>` : ''}

        <dl class="facts">
          <dt>Price</dt><dd>${esc(fmtPrice(item))}</dd>
          <dt>Source</dt><dd>${esc(item.source || '—')}</dd>
          <dt>Added</dt><dd>${esc(item.added || '—')}</dd>
          ${safeUrl(item.sourceUrl) ? `<dt>Reference</dt><dd><a href="${esc(safeUrl(item.sourceUrl))}" target="_blank" rel="noopener noreferrer">${esc(hostOf(item.sourceUrl))}</a></dd>` : ''}
          <dt>ID</dt><dd><code>${esc(item.id)}</code></dd>
        </dl>

        ${item.tags.length ? `<div class="chip-list">${item.tags.map(t => `<span class="chip static">${esc(t)}</span>`).join('')}</div>` : ''}

        <div class="status-actions" role="group" aria-label="Collection status for ${esc(store.active.name)}">
          <button type="button" data-status="owned" aria-pressed="false">Owned</button>
          <button type="button" data-status="wishlist" aria-pressed="false">Wishlist</button>
        </div>

        <div class="step-actions">
          <button type="button" class="ghost" data-step="-1">← Previous</button>
          <button type="button" class="ghost" data-step="1">Next →</button>
        </div>
      </div>
    </div>`;

  modal.hidden = false;
  document.body.classList.add('modal-open');
  showMedia(item, hasModel ? '3d' : 'img');
  updateModalStatus();
  modal.querySelector('.close').focus();
}

function showMedia(item, mode) {
  const stage = document.getElementById('media-stage');
  if (!stage) return;
  modal.querySelectorAll('[data-media]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.media === mode)));

  if (mode === '3d' && item.model) {
    const poster = item.thumbnailLarge || item.thumbnail || '';
    stage.innerHTML = `<model-viewer src="${esc(item.model)}" alt="3D model of ${esc(item.name)}"
        ${poster ? `poster="${esc(poster)}"` : ''}
        camera-controls auto-rotate shadow-intensity="1" environment-image="neutral"
        touch-action="pan-y" class="viewer"></model-viewer>
      <p class="viewer-error" hidden>This model could not be loaded.</p>`;
    const viewer = stage.querySelector('model-viewer');
    viewer.addEventListener('error', () => {
      stage.querySelector('.viewer-error').hidden = false;
    });
  } else {
    stage.innerHTML = imgHTML(item, item.thumbnailLarge || item.thumbnail, { cls: 'large-img', eager: true, phClass: 'large' })
      + (item.hasArt && item.artCaption ? `<p class="art-caption">${esc(item.artCaption)}</p>` : '')
      + (item.hasArt ? '' : '<p class="art-caption">No art yet for this item.</p>');
  }
}

function updateModalStatus() {
  if (!modalId) return;
  const st = store.status(modalId);
  modal.querySelectorAll('[data-status]').forEach(b => {
    const on = b.dataset.status === st;
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('on', on);
  });
}

function hideModal() {
  if (modal.hidden) return;
  modal.hidden = true;
  modal.innerHTML = '';
  modalId = null;
  document.body.classList.remove('modal-open');
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
}

function closeModal() {
  if (route().page === 'item') location.hash = '#/';
  else hideModal();
}

// Moves to the previous/next item in the current filtered, sorted list.
function stepModal(dir) {
  const list = queryItems(catalog.items, filters, id => store.status(id));
  const idx = list.findIndex(i => i.id === modalId);
  if (idx === -1 || !list.length) return;
  const next = list[(idx + dir + list.length) % list.length];
  location.hash = `#/item/${encodeURIComponent(next.id)}`;
}

// ---------- profiles page ----------

function renderProfiles() {
  const p = store.active;
  const profiles = store.profiles;
  const ownedItems = p.owned.map(id => catalog.byId.get(id)).filter(Boolean);
  const wishItems = p.wishlist.map(id => catalog.byId.get(id)).filter(Boolean);
  const ownedSet = new Set(p.owned);

  if (viewPage !== 'profiles') viewPage = 'profiles';

  const progress = catalog.categories.map(c => {
    const total = catalog.items.filter(i => i.category === c.id).length;
    const owned = catalog.items.filter(i => i.category === c.id && ownedSet.has(i.id)).length;
    const pct = total ? Math.round((owned / total) * 100) : 0;
    return `
      <div class="progress-row">
        <div class="progress-label"><span>${esc(c.name)}</span><span>${owned} / ${total}</span></div>
        <div class="bar" role="progressbar" aria-label="${esc(c.name)} progress"
          aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
      </div>`;
  }).join('');

  const itemRow = (it, kind) => `
    <li class="list-row">
      <a href="#/item/${encodeURIComponent(it.id)}" class="list-item">
        ${imgHTML(it, it.thumbnail, { cls: 'mini-img', phClass: 'mini' })}
        <span>
          <strong>${esc(it.name)}</strong>
          <small>${esc(it.categoryName)} · ${esc(it.rarityName)}${it.price != null ? ' · ' + esc(fmtPrice(it)) : ''}</small>
        </span>
      </a>
      <div class="row-actions">
        ${kind === 'wishlist' ? `<button type="button" class="ghost small" data-act="mark-owned" data-id="${esc(it.id)}">Mark owned</button>` : ''}
        <button type="button" class="ghost small" data-act="remove" data-id="${esc(it.id)}" data-kind="${kind}">Remove</button>
      </div>
    </li>`;

  view.innerHTML = `
    <section class="profiles">
      <div class="profile-head">
        <div>
          <p class="eyebrow">Active profile</p>
          <h1>${esc(p.name)}</h1>
          <p class="muted">${ownedItems.length} owned · ${wishItems.length} on wishlist · ${catalog.items.length} in catalog</p>
        </div>
        <div class="profile-actions">
          <button type="button" class="ghost" data-act="rename">Rename</button>
          <button type="button" class="ghost" data-act="new">New profile</button>
          <button type="button" class="ghost" data-act="export">Export</button>
          <label class="button ghost file-btn">Import
            <input type="file" accept="application/json,.json" id="import-file" hidden>
          </label>
          <button type="button" class="danger ghost" data-act="delete" ${profiles.length < 2 ? 'disabled' : ''}>Delete</button>
        </div>
      </div>

      <h2>Collection progress</h2>
      <div class="progress-list">${progress}</div>

      <div class="two-col">
        <div>
          <h2>Owned <span class="count">${ownedItems.length}</span></h2>
          ${ownedItems.length ? `<ul class="list">${ownedItems.map(it => itemRow(it, 'owned')).join('')}</ul>`
            : '<p class="muted">Nothing owned yet. Browse the catalog and mark items as owned.</p>'}
        </div>
        <div>
          <h2>Wishlist <span class="count">${wishItems.length}</span></h2>
          ${wishItems.length ? `<ul class="list">${wishItems.map(it => itemRow(it, 'wishlist')).join('')}</ul>`
            : '<p class="muted">Your wishlist is empty. Add things you want to buy someday.</p>'}
        </div>
      </div>

      <h2>Profiles</h2>
      <ul class="list profile-list">
        ${profiles.map(pr => `
          <li class="list-row">
            <span class="profile-name ${pr.id === p.id ? 'current' : ''}">
              ${esc(pr.name)} ${pr.id === p.id ? '<small>(active)</small>' : ''}
              <small>${pr.owned.length} owned · ${pr.wishlist.length} wishlist</small>
            </span>
            ${pr.id === p.id ? '' : `<button type="button" class="ghost small" data-act="switch" data-id="${esc(pr.id)}">Switch</button>`}
          </li>`).join('')}
      </ul>
    </section>`;
}

function handleProfileAction(act, id) {
  const p = store.active;
  switch (act) {
    case 'rename': {
      const name = prompt('Profile name', p.name);
      if (name && name.trim()) store.renameProfile(p.id, name);
      break;
    }
    case 'new': {
      const name = prompt('Name for the new profile', '');
      if (name !== null) { store.createProfile(name); toast('Profile created'); }
      break;
    }
    case 'delete':
      if (confirm(`Delete the profile "${p.name}"? This cannot be undone.`)) {
        store.deleteProfile(p.id);
        toast('Profile deleted');
      }
      break;
    case 'export': {
      const blob = new Blob([store.exportActive()], { type: 'application/json' });
      const a = Object.assign(document.createElement('a'), {
        href: URL.createObjectURL(blob),
        download: `${p.name.replace(/[^\w-]+/g, '_') || 'profile'}.json`,
      });
      a.click();
      URL.revokeObjectURL(a.href);
      break;
    }
    case 'switch':
      store.setActive(id);
      toast(`Switched to ${store.active.name}`);
      break;
    case 'remove':
      store.setStatus(id, 'none');
      toast('Removed');
      break;
    case 'mark-owned':
      store.setStatus(id, 'owned');
      toast('Marked as owned');
      break;
  }
}

// ---------- wiring ----------

function renderProfileSelect() {
  profileSelect.innerHTML = store.profiles
    .map(p => `<option value="${esc(p.id)}" ${p.id === store.active.id ? 'selected' : ''}>${esc(p.name)}</option>`)
    .join('');
}

function wireEvents() {
  profileSelect.addEventListener('change', () => store.setActive(profileSelect.value));

  // Delegated handlers survive re-rendering of #view.
  view.addEventListener('click', e => {
    const card = e.target.closest('.card');
    if (card) { location.hash = `#/item/${encodeURIComponent(card.dataset.id)}`; return; }

    const tab = e.target.closest('[data-cat]');
    if (tab) { filters.category = tab.dataset.cat; renderGrid(); return; }

    if (e.target.closest('[data-action="reset-filters"]')) { resetFilters(); return; }
    if (e.target.id === 'f-reset') { resetFilters(); return; }

    const act = e.target.closest('[data-act]');
    if (act) handleProfileAction(act.dataset.act, act.dataset.id);
  });

  view.addEventListener('keydown', e => {
    const card = e.target.closest?.('.card');
    if (card && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      location.hash = `#/item/${encodeURIComponent(card.dataset.id)}`;
    }
  });

  view.addEventListener('input', e => {
    switch (e.target.id) {
      case 'f-search': filters.search = e.target.value; renderGrid(); break;
      case 'f-min': filters.minPrice = e.target.value; renderGrid(); break;
      case 'f-max': filters.maxPrice = e.target.value; renderGrid(); break;
    }
  });

  view.addEventListener('change', async e => {
    switch (e.target.id) {
      case 'f-status': filters.status = e.target.value; renderGrid(); return;
      case 'f-art': filters.art = e.target.value; renderGrid(); return;
      case 'f-rarity': filters.rarity = e.target.value; renderGrid(); return;
      case 'f-sort': filters.sort = e.target.value; renderGrid(); return;
      case 'import-file': {
        const file = e.target.files[0];
        if (!file) return;
        try {
          const p = store.importProfile(await file.text());
          toast(`Imported "${p.name}"`);
        } catch (err) {
          alert(`Import failed: ${err.message}`);
        }
        e.target.value = '';
        return;
      }
    }
    if (e.target.dataset.tag) {
      const t = e.target.dataset.tag;
      e.target.checked ? filters.tags.add(t) : filters.tags.delete(t);
      renderGrid();
    }
  });

  modal.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) return closeModal();

    const st = e.target.closest('[data-status]');
    if (st) {
      const result = store.toggle(modalId, st.dataset.status);
      toast(`${catalog.byId.get(modalId).name}: ${statusLabel(result)}`);
      return;
    }
    const step = e.target.closest('[data-step]');
    if (step) return stepModal(Number(step.dataset.step));

    const media = e.target.closest('[data-media]');
    if (media) return showMedia(catalog.byId.get(modalId), media.dataset.media);

    const viewerBtn = e.target.closest('[data-viewer]');
    if (viewerBtn) {
      const viewer = modal.querySelector('model-viewer');
      if (!viewer) return;
      if (viewerBtn.dataset.viewer === 'reset') viewer.jumpCameraToGoal?.();
      if (viewerBtn.dataset.viewer === 'rotate') {
        viewer.autoRotate = !viewer.autoRotate;
        viewerBtn.setAttribute('aria-pressed', String(viewer.autoRotate));
      }
    }
  });

  modal.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeModal();
    if (e.key === 'ArrowRight' && !e.target.closest?.('model-viewer')) stepModal(1);
    if (e.key === 'ArrowLeft' && !e.target.closest?.('model-viewer')) stepModal(-1);
  });

  document.addEventListener('error', onImgError, true);
  window.addEventListener('hashchange', render);

  store.subscribe(() => {
    renderProfileSelect();
    if (viewPage === 'browse') syncFilterControls();
    render();
    if (modalId) updateModalStatus();
  });
}

async function init() {
  try {
    catalog = await loadCatalog();
  } catch (err) {
    view.innerHTML = `<div class="notice error">
      <strong>Could not load the catalog.</strong> ${esc(err.message)}
      <p>Serve this folder over HTTP (for example <code>python3 -m http.server</code>) rather than opening the file directly.</p>
    </div>`;
    return;
  }

  const name = catalog.game.name || 'Cosmetics';
  document.getElementById('brand').textContent = name;
  document.title = `${name} · ${catalog.game.subtitle || 'Cosmetics Catalog'}`;

  wireEvents();
  renderProfileSelect();
  render();
}

init();
