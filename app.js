(() => {
  'use strict';

  // The fixed list of participants. No one else can be added.
  const MEMBERS = [
    'Luke', 'Nitheesh', 'Sherin', 'Anushya', 'Sujith', 'Vishnu', 'Suhana',
    'Maya', 'Mishal', 'Ragin', 'Nithin', 'Irshad', 'Nazeer', 'Seydali',
    'Abin', 'Shiju', 'Sudheeran', 'Chinmayee',
  ];
  const CONFIG = window.WISHLIST_CONFIG || {};
  const MAX_GIFTS = 3;   // each person can list at most 3 gift ideas

  // ───────────────────────── Storage ─────────────────────────
  // Both stores expose: init(), subscribe(cb), get(name), put(name, record).
  // Records are keyed by member name, so duplicates are impossible.

  const LocalStore = {
    key: 'secret-santa-wishlists-v1',
    shared: false,
    _read() {
      try { return JSON.parse(localStorage.getItem(this.key)) || {}; } catch { return {}; }
    },
    async init() {},
    subscribe(cb) {
      cb(this._read());
      window.addEventListener('storage', (e) => { if (e.key === this.key) cb(this._read()); });
    },
    async get(name) { return this._read()[name] || null; },
    async put(name, record) {
      const all = this._read();
      all[name] = record;
      localStorage.setItem(this.key, JSON.stringify(all));
      this._cb && this._cb(all);
    },
  };

  const FirebaseStore = {
    shared: true,
    async init() {
      const v = '10.12.2';
      const [{ initializeApp }, fs] = await Promise.all([
        import(`https://www.gstatic.com/firebasejs/${v}/firebase-app.js`),
        import(`https://www.gstatic.com/firebasejs/${v}/firebase-firestore.js`),
      ]);
      this.fs = fs;
      this.db = fs.getFirestore(initializeApp(CONFIG.firebase));
      this.col = fs.collection(this.db, CONFIG.collection || 'wishlists');
    },
    subscribe(cb) {
      this.fs.onSnapshot(this.col, (snap) => {
        const all = {};
        snap.forEach((d) => { all[d.id] = d.data(); });
        cb(all);
      }, (err) => {
        console.error(err);
        toast('⚠️ Could not load wishlists. Check your Firebase setup.');
      });
    },
    async get(name) {
      const d = await this.fs.getDoc(this.fs.doc(this.col, name));
      return d.exists() ? d.data() : null;
    },
    async put(name, record) {
      await this.fs.setDoc(this.fs.doc(this.col, name), record);
    },
  };

  let store = CONFIG.firebase ? FirebaseStore : LocalStore;

  // ───────────────────────── PIN (stored hashed in the database) ─────────────────────────
  async function hashPin(name, pin, salt) {
    const data = new TextEncoder().encode(`${salt}:${name.toLowerCase()}:${pin}`);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function newSalt() {
    return [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function pinMatches(name, pin, rec) {
    return !!(rec && rec.pinHash && (await hashPin(name, pin, rec.salt)) === rec.pinHash);
  }

  // ───────────────────────── State & helpers ─────────────────────────
  let wishlists = {};
  let filter = 'all';
  let viewing = null;               // member currently shown in the view dialog
  const session = { name: null, pin: null };   // who is editing right now

  const $ = (s, el = document) => el.querySelector(s);
  const el = (tag, attrs = {}, ...children) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    children.flat().forEach((c) => c != null && n.append(c));
    return n;
  };
  const initials = (name) => name.slice(0, 2).toUpperCase();
  const colorClass = (name) => `c${MEMBERS.indexOf(name) % 4}`;
  const isSubmitted = (name) => !!(wishlists[name] && wishlists[name].items && wishlists[name].items.length);

  // Profile photo from images/<name>.webp; falls back to coloured initials if missing.
  function avatar(name) {
    const img = el('img', { src: `images/${name.toLowerCase()}.webp`, alt: '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', () => img.remove());
    return el('div', { class: `avatar ${colorClass(name)}`, 'aria-hidden': 'true' },
      initials(name), img, el('span', { class: 'hat', text: '🎅' }));
  }

  // Renders text, turning http(s) links into safe anchors.
  function linkify(text) {
    const frag = document.createDocumentFragment();
    text.split(/(https?:\/\/[^\s]+)/g).forEach((part, i) => {
      if (i % 2) frag.append(el('a', { href: part, target: '_blank', rel: 'noopener noreferrer', text: 'link ↗' }));
      else if (part) frag.append(part);
    });
    return frag;
  }

  function timeAgo(iso) {
    if (!iso) return '';
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
    return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  // ───────────────────────── Home page ─────────────────────────
  function renderStats() {
    const done = MEMBERS.filter(isSubmitted).length;
    $('#statTotal').textContent = MEMBERS.length;
    $('#statDone').textContent = done;
    $('#statPending').textContent = MEMBERS.length - done;
    $('#progressBar').style.width = `${(done / MEMBERS.length) * 100}%`;
  }

  function renderGrid() {
    const grid = $('#memberGrid');
    const list = MEMBERS.filter((n) =>
      filter === 'all' ? true : filter === 'done' ? isSubmitted(n) : !isSubmitted(n));

    grid.replaceChildren(...list.map((name, i) => {
      const done = isSubmitted(name);
      const count = done ? Math.min(wishlists[name].items.length, MAX_GIFTS) : 0;
      const card = el('article', { class: `card ${done ? 'done' : 'pending'}` },
        avatar(name),
        el('h3', { text: name }),
        el('span', { class: `status ${done ? 'done' : 'pending'}` },
          el('span', { class: 'dot' }), done ? 'Wishlist shared' : 'Pending'),
        done ? el('span', { class: 'count', text: `${count} gift idea${count === 1 ? '' : 's'}` }) : null,
        el('button', {
          class: `btn btn-sm ${done ? 'btn-green' : 'btn-ghost'}`,
          onclick: () => openView(name),
        }, done ? 'View Wishlist' : 'View Profile'),
      );
      card.style.animationDelay = `${Math.min(i * 35, 500)}ms`;
      return card;
    }));

    if (!list.length) {
      grid.append(el('p', { class: 'empty', text: filter === 'done' ? 'No wishlists yet — be the first! 🎄' : 'Everyone has shared their wishlist! 🎉' }));
    }
  }

  function renderAll() {
    renderStats();
    renderGrid();
    if (viewing && $('#viewDialog').open) renderView(viewing);
  }

  document.querySelectorAll('.chip').forEach((chip) => chip.addEventListener('click', () => {
    filter = chip.dataset.filter;
    document.querySelectorAll('.chip').forEach((c) => {
      c.classList.toggle('active', c === chip);
      c.setAttribute('aria-selected', c === chip);
    });
    renderGrid();
  }));

  // ───────────────────────── View wishlist ─────────────────────────
  function renderView(name) {
    const rec = wishlists[name];
    const content = $('#viewContent');
    const head = el('div', { class: 'view-head' }, avatar(name),
      el('div', {},
        el('h3', { class: 'modal-title', text: `🎁 ${name}'s Wishlist` }),
        rec && rec.updatedAt ? el('span', { class: 'updated', text: `Updated ${timeAgo(rec.updatedAt)}` }) : null));

    if (!isSubmitted(name)) {
      content.replaceChildren(head,
        el('div', { class: 'pending-msg' },
          el('span', { class: 'big', text: '⏳' }),
          el('p', { class: 'muted', text: `${name} hasn't shared a wishlist yet. Check back soon!` })),
        el('div', { class: 'view-actions' },
          el('button', { class: 'btn btn-red', onclick: () => openEdit(name) }, `Add ${name}'s wishlist`)));
      return;
    }

    const gifts = el('ul', { class: 'gift-list' }, rec.items.slice(0, MAX_GIFTS).map((it, i) => {
      const li = el('li', { class: 'gift' },
        el('span', { class: 'gift-icon', text: ['🎁', '🎀', '⭐', '🧸', '🎄'][i % 5] }),
        el('div', { class: 'gift-body' },
          el('div', { class: 'gift-name', text: it.name }),
          it.description ? el('div', { class: 'gift-desc' }, linkify(it.description)) : null),
        it.price ? el('span', { class: 'gift-price', text: it.price }) : null);
      li.style.animationDelay = `${i * 50}ms`;
      return li;
    }));

    const pref = (cls, title, text) => text
      ? el('div', { class: `pref ${cls}` }, el('h4', { text: title }), el('p', { text }))
      : null;

    content.replaceChildren(head, gifts,
      el('div', { class: 'prefs' },
        pref('', '💚 Things I Like', rec.likes),
        pref('no', '🚫 Things I Don\'t Want', rec.dislikes),
        pref('budget', '💰 Budget Preference', rec.budget),
        pref('', '📝 Notes for my Santa', rec.notes)),
      el('div', { class: 'view-actions' },
        el('button', { class: 'btn btn-ghost btn-sm', onclick: () => openEdit(name) }, '✏️ Edit (needs PIN)')));
  }

  function openView(name) {
    viewing = name;
    renderView(name);
    $('#viewDialog').showModal();
  }

  // ───────────────────────── Add / edit wishlist ─────────────────────────
  const memberSelect = $('#memberSelect');
  MEMBERS.forEach((n) => memberSelect.append(el('option', { value: n, text: n })));

  function showStep(which) {
    $('#identifyForm').hidden = which !== 'identify';
    $('#wishlistForm').hidden = which !== 'wishlist';
  }

  function updatePinArea() {
    const name = memberSelect.value;
    $('#identifyError').textContent = '';
    $('#pinArea').hidden = !name;
    $('#pinInput').value = '';
    $('#pinConfirm').value = '';
    if (!name) return;
    const hasPin = !!(wishlists[name] && wishlists[name].pinHash);
    $('#pinHint').textContent = hasPin
      ? `Welcome back, ${name}! Enter your PIN to edit your wishlist.`
      : `First time here? Create a 4-digit PIN. You'll need it to edit your wishlist later — keep it secret! 🤫`;
    $('#pinLabel').textContent = hasPin ? 'Your PIN' : 'Create PIN';
    $('#pinConfirmWrap').hidden = hasPin;
    $('#pinConfirm').required = !hasPin;
  }
  memberSelect.addEventListener('change', updatePinArea);

  // From a member's profile the name is pre-selected, so they only type the PIN.
  function openEdit(name = '') {
    $('#viewDialog').close();
    showStep('identify');
    memberSelect.value = name;
    updatePinArea();
    $('#editDialog').showModal();
    (name ? $('#pinInput') : memberSelect).focus();
  }
  $('#addWishlistBtn').addEventListener('click', () => openEdit());

  $('#identifyForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = memberSelect.value;
    const pin = $('#pinInput').value.trim();
    const err = $('#identifyError');
    if (!name) { err.textContent = 'Please select your name.'; return; }
    if (!/^\d{4}$/.test(pin)) { err.textContent = 'PIN must be exactly 4 digits.'; return; }

    // Always check against the latest copy in the database.
    let rec;
    try { rec = await store.get(name); } catch { err.textContent = 'Could not reach the database. Try again.'; return; }
    if (rec && rec.pinHash) {
      if (!(await pinMatches(name, pin, rec))) { err.textContent = 'That PIN doesn\'t match. Only the owner can edit this wishlist.'; return; }
    } else if (pin !== $('#pinConfirm').value.trim()) {
      err.textContent = 'The two PINs don\'t match.'; return;
    }

    session.name = name;
    session.pin = pin;
    fillWishlistForm(name, rec);
    showStep('wishlist');
    $('.item-name').focus();
  });

  function addItemRow(item = {}) {
    const row = $('#itemTemplate').content.firstElementChild.cloneNode(true);
    $('.item-name', row).value = item.name || '';
    $('.item-desc', row).value = item.description || '';
    $('.item-price', row).value = item.price || '';
    $('.remove-item', row).addEventListener('click', () => {
      row.remove();
      if (!$('#itemsList').children.length) addItemRow();
      renumber();
    });
    $('#itemsList').append(row);
    renumber();
    return row;
  }
  // Renumbers rows and hides "Add another" once the 3-gift limit is reached.
  function renumber() {
    const rows = [...$('#itemsList').children];
    rows.forEach((r, i) => { $('.item-num', r).textContent = i + 1; });
    const full = rows.length >= MAX_GIFTS;
    $('#addItemBtn').hidden = full;
    $('#giftLimitNote').hidden = !full;
  }
  $('#addItemBtn').addEventListener('click', () => {
    if ($('#itemsList').children.length >= MAX_GIFTS) return;
    $('.item-name', addItemRow()).focus();
  });

  function fillWishlistForm(name, rec) {
    rec = rec || {};
    $('#wishlistFormTitle').textContent = `🎁 ${name}'s Wishlist`;
    $('#itemsList').replaceChildren();
    const items = rec.items && rec.items.length ? rec.items.slice(0, MAX_GIFTS) : [{}];
    items.forEach(addItemRow);
    $('#likesInput').value = rec.likes || '';
    $('#dislikesInput').value = rec.dislikes || '';
    $('#budgetInput').value = rec.budget || '';
    $('#notesInput').value = rec.notes || '';
    $('#wishlistError').textContent = '';
  }

  $('#wishlistForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#wishlistError');
    const items = [...$('#itemsList').children].map((r) => ({
      name: $('.item-name', r).value.trim().slice(0, 120),
      description: $('.item-desc', r).value.trim().slice(0, 500),
      price: $('.item-price', r).value.trim().slice(0, 60),
    })).filter((it) => it.name).slice(0, MAX_GIFTS);
    if (!items.length) { err.textContent = 'Add at least one gift idea.'; return; }

    const btn = $('#saveBtn');
    btn.disabled = true;
    btn.textContent = 'Wrapping it up…';
    try {
      const { name, pin } = session;
      // Re-check the PIN against the latest database copy right before writing.
      const current = await store.get(name);
      let salt, pinHash;
      if (current && current.pinHash) {
        if (!(await pinMatches(name, pin, current))) throw new Error('PIN no longer matches. Please start again.');
        ({ salt, pinHash } = current);
      } else {
        salt = newSalt();
        pinHash = await hashPin(name, pin, salt);
      }
      const now = new Date().toISOString();
      await store.put(name, {
        name, salt, pinHash, items,
        likes: $('#likesInput').value.trim().slice(0, 1000),
        dislikes: $('#dislikesInput').value.trim().slice(0, 1000),
        budget: $('#budgetInput').value.trim().slice(0, 100),
        notes: $('#notesInput').value.trim().slice(0, 1000),
        submittedAt: (current && current.submittedAt) || now,
        updatedAt: now,
      });
      $('#editDialog').close();
      toast(`🎄 Saved! ${name}'s Santa will love this.`);
      openView(name);
    } catch (ex) {
      console.error(ex);
      err.textContent = ex.message || 'Could not save. Please try again.';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save My Wishlist ✨';
    }
  });

  // ───────────────────────── Dialog plumbing ─────────────────────────
  document.querySelectorAll('dialog').forEach((d) => {
    d.addEventListener('click', (e) => {
      if (e.target === d || e.target.closest('[data-close]')) d.close();
    });
  });
  $('#editDialog').addEventListener('close', () => { session.name = session.pin = null; });
  $('#viewDialog').addEventListener('close', () => { viewing = null; });

  // ───────────────────────── Boot ─────────────────────────
  (async () => {
    try {
      await store.init();
    } catch (ex) {
      console.error(ex);
      toast('⚠️ Couldn\'t connect to the shared database — using this browser only.');
      store = LocalStore;
    }
    LocalStore._cb = (all) => { wishlists = all; renderAll(); };
    store.subscribe((all) => { wishlists = all; renderAll(); });
    if (!store.shared) console.info('Secret Santa: Firebase not configured — data is saved in this browser only.');
  })();
})();
