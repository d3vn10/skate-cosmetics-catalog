// Profile storage. Keeps every profile's owned and wishlist ids in localStorage.
// The public methods are the only thing the UI touches, so swapping this for a
// server-backed store later only needs the same method names.

const KEY = 'cosmetics-site.profiles.v1';
const EXPORT_FORMAT = 'cosmetics-profile';

const uid = () => Math.random().toString(36).slice(2, 10);

function newProfile(name) {
  return { id: uid(), name: (name || '').trim() || 'New profile', owned: [], wishlist: [], created: Date.now(), card: {} };
}

export class ProfileStore {
  constructor() {
    this.state = this._load();
    this.listeners = new Set();
  }

  _load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s && s.profiles && Object.keys(s.profiles).length && s.profiles[s.activeId]) return s;
    } catch (err) {
      console.warn('Could not read saved profiles, starting fresh', err);
    }
    const p = newProfile('Me');
    return { activeId: p.id, profiles: { [p.id]: p } };
  }

  _save() {
    localStorage.setItem(KEY, JSON.stringify(this.state));
    this.listeners.forEach(fn => fn(this.state));
  }

  subscribe(fn) { this.listeners.add(fn); }

  get profiles() {
    return Object.values(this.state.profiles).sort((a, b) => a.created - b.created);
  }

  get active() { return this.state.profiles[this.state.activeId]; }

  setActive(id) {
    if (!this.state.profiles[id]) return;
    this.state.activeId = id;
    this._save();
  }

  createProfile(name) {
    const p = newProfile(name);
    this.state.profiles[p.id] = p;
    this.state.activeId = p.id;
    this._save();
    return p;
  }

  renameProfile(id, name) {
    const p = this.state.profiles[id];
    if (!p) return;
    p.name = (name || '').trim() || p.name;
    this._save();
  }

  /** Rip card look: { title, avatar, banner } (avatar/banner are small data URLs or preset ids). */
  updateCard(id, patch) {
    const p = this.state.profiles[id];
    if (!p) return;
    p.card = { ...(p.card || {}), ...patch };
    this._save();
  }

  deleteProfile(id) {
    if (Object.keys(this.state.profiles).length < 2) return false;
    delete this.state.profiles[id];
    if (this.state.activeId === id) this.state.activeId = this.profiles[0].id;
    this._save();
    return true;
  }

  /** 'owned' | 'wishlist' | 'none' for the active profile. */
  status(itemId) {
    const p = this.active;
    if (p.owned.includes(itemId)) return 'owned';
    if (p.wishlist.includes(itemId)) return 'wishlist';
    return 'none';
  }

  setStatus(itemId, status) {
    const p = this.active;
    p.owned = p.owned.filter(id => id !== itemId);
    p.wishlist = p.wishlist.filter(id => id !== itemId);
    if (status === 'owned') p.owned.push(itemId);
    if (status === 'wishlist') p.wishlist.push(itemId);
    this._save();
  }

  /** Clicking the same status again clears it. */
  toggle(itemId, kind) {
    this.setStatus(itemId, this.status(itemId) === kind ? 'none' : kind);
    return this.status(itemId);
  }

  exportActive() {
    const p = this.active;
    return JSON.stringify({
      format: EXPORT_FORMAT,
      version: 1,
      name: p.name,
      owned: p.owned,
      wishlist: p.wishlist,
      card: p.card || {},
    }, null, 2);
  }

  /** Imports a single exported profile as a new profile. Returns the created profile. */
  importProfile(text) {
    const data = JSON.parse(text);
    if (data.format !== EXPORT_FORMAT || !Array.isArray(data.owned) || !Array.isArray(data.wishlist)) {
      throw new Error('This file is not a profile export.');
    }
    const p = this.createProfile(data.name || 'Imported profile');
    p.owned = [...new Set(data.owned.map(String))];
    p.wishlist = [...new Set(data.wishlist.map(String))].filter(id => !p.owned.includes(id));
    if (data.card && typeof data.card === 'object') p.card = { title: String(data.card.title || ''), avatar: String(data.card.avatar || ''), banner: String(data.card.banner || '') };
    this._save();
    return p;
  }
}
