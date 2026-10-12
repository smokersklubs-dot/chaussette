/* SKLUBS Configurateur — back-office (produits, prix, catégories, projets). Aucune dépendance.
   Serveur : WordPress (API REST + jeton) par défaut, ou Supabase si window.SKLUBS_ADMIN.api est fourni (voir admin/supabase-admin.js). */
(function () {
  'use strict';
  const A = window.SKLUBS_ADMIN || {};
  const root = document.getElementById('sklubs-admin');
  if (!root) return;

  /* ---------- outils ---------- */
  const api = A.api || (async (path, opts = {}) => {
    const r = await fetch(A.root + path, { credentials: 'same-origin', ...opts, headers: { 'X-WP-Nonce': A.nonce, 'Content-Type': 'application/json' } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || `Erreur ${r.status}`);
    return j;
  });
  const h = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'value') n.value = v;
      else if (k === 'checked') n.checked = !!v;
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
    return n;
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const num = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
  const slug = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  const money = (v, c = 'EUR') => (v === null || v === undefined ? '—' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: c || 'EUR' }).format(v));
  const getP = (o, path) => path.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
  const setP = (o, path, v) => { const ks = path.split('.'); let a = o; ks.slice(0, -1).forEach((k) => { if (a[k] == null || typeof a[k] !== 'object') a[k] = {}; a = a[k]; }); a[ks.at(-1)] = v; };

  let toastT;
  const toast = (msg, bad) => {
    let t = document.querySelector('.sk-toast');
    if (!t) { t = h('div', { class: 'sk-toast' }); document.body.append(t); }
    t.textContent = msg; t.classList.toggle('bad', !!bad); t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3500);
  };

  /* ---------- état ---------- */
  const S = { view: 'list', products: [], categories: [], cur: null, tab: 'general', dirty: false };
  const markDirty = () => { S.dirty = true; const b = document.querySelector('.sk-save'); if (b) b.disabled = false; const d = document.querySelector('.sk-dirty'); if (d) d.hidden = false; };
  window.addEventListener('beforeunload', (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- champs liés au produit courant ---------- */
  const P = () => S.cur.product;
  function field(label, input, help) {
    return h('label', { class: 'sk-field' }, h('span', { class: 'sk-label' }, label), input, help ? h('span', { class: 'sk-help' }, help) : null);
  }
  function text(path, opts = {}) {
    return h('input', { type: 'text', value: getP(P(), path) ?? '', placeholder: opts.placeholder, disabled: opts.disabled,
      oninput: (e) => { setP(P(), path, opts.transform ? opts.transform(e.target.value) : e.target.value); markDirty(); opts.after?.(); } });
  }
  function number(path, opts = {}) {
    const v = getP(P(), path);
    return h('input', { type: 'number', step: opts.step || 'any', min: opts.min, value: v ?? '', placeholder: opts.placeholder || 'à définir',
      oninput: (e) => { setP(P(), path, num(e.target.value)); markDirty(); opts.after?.(); } });
  }
  function select(path, options, opts = {}) {
    const v = getP(P(), path);
    return h('select', { onchange: (e) => { setP(P(), path, e.target.value); markDirty(); opts.after?.(); } },
      options.map((o) => h('option', { value: o.value, selected: o.value === v ? 'selected' : null }, o.label)));
  }
  function mediaInput(path, kind) {
    const input = text(path, { placeholder: kind === 'model' ? 'URL ou chemin du fichier .glb' : 'URL de l\'image' });
    const btn = h('button', { type: 'button', class: 'button', onclick: () => pickMedia(kind, (url) => { setP(P(), path, url); input.value = url; markDirty(); }) }, 'Médiathèque');
    return h('div', { class: 'sk-inline' }, input, btn);
  }

  /* tableau éditable : rows = tableau d'objets ; cols = [{label, key | get/set, type, options, width}] */
  function table(rows, cols, opts = {}) {
    const wrap = h('div', { class: 'sk-table-wrap' });
    const draw = () => {
      wrap.innerHTML = '';
      const t = h('table', { class: 'sk-table' },
        h('thead', {}, h('tr', {}, cols.map((c) => h('th', { style: c.width ? `width:${c.width}` : null, title: c.hint || null }, c.label)), h('th', { style: 'width:36px' }))),
        h('tbody', {}, rows.map((row, i) => h('tr', {}, cols.map((c) => h('td', {}, cell(row, i, c))),
          opts.remove === false ? null : h('td', {}, h('button', { type: 'button', class: 'sk-x', title: 'Supprimer la ligne', onclick: () => { opts.onRemove ? opts.onRemove(row, i) : rows.splice(i, 1); markDirty(); draw(); opts.after?.(); } }, '×'))))));
      wrap.append(t);
      if (opts.add !== false) wrap.append(h('button', { type: 'button', class: 'button sk-add', onclick: () => { const r = opts.newRow ? opts.newRow() : {}; if (opts.onAdd) opts.onAdd(r); else rows.push(r); markDirty(); draw(); opts.after?.(); } }, opts.addLabel || '+ Ajouter'));
    };
    const cell = (row, i, c) => {
      const get = () => (c.get ? c.get(row, i) : getP(row, c.key));
      const put = (v) => { c.set ? c.set(row, v, i) : setP(row, c.key, v); markDirty(); opts.after?.(); };
      const v = get();
      switch (c.type) {
        case 'number': return h('input', { type: 'number', step: c.step || 'any', value: v ?? '', placeholder: c.placeholder || 'à définir', oninput: (e) => put(num(e.target.value)) });
        case 'check': return h('input', { type: 'checkbox', checked: !!v, onchange: (e) => put(e.target.checked) });
        case 'color': return h('div', { class: 'sk-inline' }, h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(v || '') ? v : '#000000', oninput: (e) => { put(e.target.value); e.target.nextSibling.value = e.target.value; } }), h('input', { type: 'text', value: v ?? '', class: 'sk-hex', oninput: (e) => put(e.target.value) }));
        case 'select': return h('select', { onchange: (e) => put(e.target.value) }, (typeof c.options === 'function' ? c.options() : c.options).map((o) => h('option', { value: o.value, selected: o.value === v ? 'selected' : null }, o.label)));
        case 'multi': {
          const cur = new Set(v || []);
          return h('div', { class: 'sk-multi' }, (typeof c.options === 'function' ? c.options() : c.options).map((o) => h('label', {}, h('input', { type: 'checkbox', checked: cur.has(o.value), onchange: (e) => { e.target.checked ? cur.add(o.value) : cur.delete(o.value); put([...cur]); } }), o.label)));
        }
        default: return h('input', { type: 'text', value: v ?? '', placeholder: c.placeholder || '', oninput: (e) => put(c.slug ? slug(e.target.value) : e.target.value), onblur: c.slug ? (e) => { e.target.value = get() ?? ''; } : null });
      }
    };
    draw();
    return wrap;
  }

  /* ---------- vues ---------- */
  async function loadList() {
    [S.products, S.categories] = await Promise.all([api('admin/products'), api('admin/categories')]);
  }

  function shell(title, actions, body) {
    root.innerHTML = '';
    root.append(h('div', { class: 'sk-head' }, h('h1', {}, title), h('div', { class: 'sk-actions' }, actions)), body);
  }

  function viewList() {
    S.view = 'list';
    const catName = (id) => S.categories.find((c) => c.id === id)?.label || id || '—';
    const rows = S.products.map((p) => h('article', { class: 'sk-pcard' },
      h('a', { href: '#', class: 'sk-pcard-img', onclick: (e) => { e.preventDefault(); openProduct(p.id); } },
        p.thumbnail ? h('img', { src: resolveUrl(p.thumbnail), alt: '' }) : (() => { const s = h('span'); s.innerHTML = SVG.bottle; return s; })(),
        h('span', { class: `sk-pill ${p.status}` }, p.status === 'publish' ? 'En ligne' : 'Brouillon')),
      h('div', { class: 'sk-pcard-body' },
        h('a', { href: '#', class: 'sk-pcard-name', onclick: (e) => { e.preventDefault(); openProduct(p.id); } }, p.name),
        h('small', {}, `${catName(p.category)} · ${p.variants} variante${p.variants > 1 ? 's' : ''} · modifié le ${new Date(p.modified).toLocaleDateString('fr-FR')}`),
        h('div', { class: 'sk-row-actions' },
          h('button', { class: 'button button-primary', onclick: () => openProduct(p.id) }, 'Modifier'),
          h('button', { class: 'button', onclick: () => duplicate(p.id) }, 'Dupliquer'),
          A.configuratorUrl ? h('a', { class: 'button', target: '_blank', href: `${A.configuratorUrl.replace(/\/$/, '')}/configurateur.html?produit=${p.id}` }, 'Voir') : null,
          h('button', { class: 'button sk-danger', onclick: () => remove(p.id, p.name) }, 'Supprimer')))));
    const fileIn = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: importJson });
    shell('Configurateur — produits', [
      h('button', { class: 'button button-primary', onclick: () => newProduct() }, '+ Nouveau produit'),
      h('button', { class: 'button', onclick: () => fileIn.click() }, 'Importer un JSON'), fileIn,
      h('button', { class: 'button', onclick: viewCategories }, 'Catégories'),
      A.projects ? h('button', { class: 'button', onclick: viewProjects }, 'Projets clients') : null,
      A.logout ? h('button', { class: 'button', onclick: A.logout }, 'Déconnexion') : null,
    ], h('div', {},
      S.products.length
        ? h('div', { class: 'sk-plist' }, rows, h('button', { type: 'button', class: 'sk-tile-add', onclick: () => newProduct() }, h('b', {}, '+'), h('span', {}, 'Nouveau produit')))
        : h('p', {}, 'Aucun produit. Créez-en un ou importez un fichier product.json.'),
      h('p', { class: 'sk-help' }, 'Un produit « En ligne » apparaît sur l\'accueil des configurateurs et peut être configuré. Les prix vides restent « sur devis » côté client.')));
  }

  /* ---------- projets clients (Supabase) ---------- */
  const INTENT = { quote: 'Devis', order: 'Commande', save: 'Projet enregistré' };
  const PSTATUS = { new: 'Nouveau', in_progress: 'En cours', quoted: 'Devis envoyé', ordered: 'Commandé', done: 'Terminé', cancelled: 'Annulé' };
  async function viewProjects() {
    S.view = 'projects';
    let list = [];
    try { list = await A.projects.list(); } catch (e) { toast(e.message, true); }
    const detail = h('pre', { class: 'sk-json-view', hidden: true });
    const price = (pr) => (pr && pr.unit !== null && pr.unit !== undefined ? `${money(pr.unit, pr.currency)} / u · ${money(pr.total, pr.currency)}${pr.taxLabel ? ` ${pr.taxLabel}` : ''}` : 'Sur devis');
    const rows = list.map((r) => h('tr', {},
      h('td', {}, new Date(r.created_at).toLocaleString('fr-FR')),
      h('td', {}, h('strong', {}, r.reference)),
      h('td', {}, INTENT[r.intent] || r.intent),
      h('td', {}, r.product_id || '—'),
      h('td', {}, String(r.quantity ?? '—')),
      h('td', {}, price(r.price_server)),
      h('td', {}, h('select', { onchange: async (e) => { try { await A.projects.setStatus(r.id, e.target.value); toast('Statut mis à jour.'); } catch (err) { toast(err.message, true); } } },
        Object.entries(PSTATUS).map(([v, l]) => h('option', { value: v, selected: v === r.status ? 'selected' : null }, l)))),
      h('td', {}, Object.entries(r.files || {}).map(([k, path]) => h('button', { type: 'button', class: 'button-link', onclick: async () => { try { window.open(await A.projects.fileUrl(path), '_blank'); } catch (e) { toast(e.message, true); } } }, k)), r.wc_order_id ? h('div', { class: 'sk-sub' }, `Commande WooCommerce n° ${r.wc_order_id}`) : null),
      h('td', {}, h('button', { class: 'button', onclick: () => { detail.hidden = false; detail.textContent = JSON.stringify(r.project, null, 2); detail.scrollIntoView({ behavior: 'smooth' }); } }, 'Détail'))));
    shell('Projets clients', [h('button', { class: 'button', onclick: () => viewList() }, '← Produits'), h('button', { class: 'button', onclick: viewProjects }, 'Actualiser')],
      h('div', {}, list.length
        ? h('table', { class: 'widefat striped sk-list' }, h('thead', {}, h('tr', {}, ['Date', 'Référence', 'Demande', 'Produit', 'Qté', 'Prix (serveur)', 'Statut', 'Fichiers', ''].map((t) => h('th', {}, t)))), h('tbody', {}, rows))
        : h('p', {}, 'Aucun projet pour le moment.'), detail));
  }

  function viewCategories() {
    S.view = 'categories';
    const cats = clone(S.categories);
    shell('Catégories', [
      h('button', { class: 'button', onclick: viewList }, '← Produits'),
      h('button', { class: 'button button-primary', onclick: async () => { try { S.categories = await api('admin/categories', { method: 'PUT', body: JSON.stringify(cats) }); S.dirty = false; toast('Catégories enregistrées.'); } catch (e) { toast(e.message, true); } } }, 'Enregistrer'),
    ], h('div', { class: 'sk-card' },
      h('p', { class: 'sk-help' }, 'L\'ordre des lignes est l\'ordre des filtres sur l\'accueil. Une catégorie sans produit en ligne s\'affiche « À venir ».'),
      table(cats, [
        { label: 'Identifiant', key: 'id', slug: true, width: '160px' },
        { label: 'Nom', key: 'label' },
        { label: 'Description', key: 'desc' },
      ], { newRow: () => ({ id: '', label: '', desc: '' }), addLabel: '+ Ajouter une catégorie' })));
  }

  async function openProduct(id) {
    if (S.dirty && !confirm('Des modifications ne sont pas enregistrées. Continuer ?')) return;
    try {
      const r = await api(`admin/products/${id}`);
      S.cur = { id, isNew: false, status: r.status, product: r.product };
      S.dirty = false; S.tab = 'general'; viewEdit();
    } catch (e) { toast(e.message, true); }
  }

  function newProduct(from) {
    const p = clone(from || A.template || {});
    p.id = ''; p.name = from ? `${from.name} (copie)` : 'Nouveau produit';
    S.cur = { id: '', isNew: true, status: 'draft', product: p };
    S.dirty = true; S.tab = 'general'; viewEdit();
  }

  async function duplicate(id) {
    try { const r = await api(`admin/products/${id}`); newProduct(r.product); toast('Copie créée : choisissez un identifiant puis enregistrez.'); } catch (e) { toast(e.message, true); }
  }

  async function remove(id, name) {
    if (!confirm(`Supprimer définitivement « ${name} » ?`)) return;
    try { await api(`admin/products/${id}`, { method: 'DELETE' }); await loadList(); viewList(); toast('Produit supprimé.'); } catch (e) { toast(e.message, true); }
  }

  function importJson(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    f.text().then((t) => {
      const p = JSON.parse(t);
      if (!p || !p.sizes) throw new Error('Ce fichier ne ressemble pas à un product.json.');
      S.cur = { id: p.id || '', isNew: true, status: 'draft', product: p };
      S.dirty = true; S.tab = 'general'; viewEdit(); toast('Produit importé : vérifiez puis enregistrez.');
    }).catch((err) => toast(err.message, true));
  }

  async function save() {
    const p = P();
    const id = S.cur.isNew ? slug(S.cur.id || p.id || p.name) : S.cur.id;
    if (!id || id.length < 2) { toast('Choisissez un identifiant (onglet Général).', true); S.tab = 'general'; viewEdit(); return; }
    if (S.cur.isNew && S.products.some((x) => x.id === id) && !confirm(`L'identifiant « ${id} » existe déjà. Le remplacer ?`)) return;
    try {
      const r = await api(`admin/products/${id}`, { method: 'PUT', body: JSON.stringify({ status: S.cur.status, product: p }) });
      S.cur = { id, isNew: false, status: r.status, product: r.product };
      S.dirty = false; await loadList(); viewEdit(); toast('Produit enregistré.');
    } catch (e) { toast(e.message, true); }
  }

  /* ---------- éditeur ---------- */
  const TABS = [['general', 'Général'], ['variants', 'Variantes'], ['materials', 'Matières & finitions'], ['colors', 'Couleurs & pièces'], ['marking', 'Marquage'], ['pricing', 'Prix & quantités'], ['advanced', 'Avancé (JSON)']];

  function viewEdit() {
    S.view = 'edit';
    const p = P();
    p.pricing = p.pricing || {}; p.quantity = p.quantity || {}; p.card = p.card || {}; p.colors = p.colors || { catalog: [], defaults: {} };
    const body = h('div', { class: 'sk-card' });
    const tabs = h('nav', { class: 'sk-tabs' }, TABS.map(([k, l]) => h('button', { type: 'button', class: S.tab === k ? 'is-active' : '', onclick: () => { S.tab = k; viewEdit(); } }, l)));
    shell(S.cur.isNew ? 'Nouveau produit' : p.name, [
      h('button', { class: 'button', onclick: () => { if (S.dirty && !confirm('Quitter sans enregistrer ?')) return; S.dirty = false; viewList(); } }, '← Produits'),
      h('span', { class: 'sk-dirty', hidden: !S.dirty }, 'Non enregistré'),
      h('select', { class: 'sk-status', onchange: (e) => { S.cur.status = e.target.value; markDirty(); } },
        h('option', { value: 'draft', selected: S.cur.status !== 'publish' ? 'selected' : null }, 'Brouillon'),
        h('option', { value: 'publish', selected: S.cur.status === 'publish' ? 'selected' : null }, 'En ligne')),
      h('button', { class: 'button button-primary sk-save', disabled: !S.dirty, onclick: save }, 'Enregistrer'),
    ], h('div', {}, tabs, body));
    ({ general, variants, materials, colors, marking, pricing, advanced })[S.tab](body, p);
  }

  const sizeOpts = () => (P().sizes || []).map((s) => ({ value: s.id, label: s.label || s.id }));
  const matOpts = () => (P().materials || []).map((m) => ({ value: m.id, label: m.label || m.id }));
  const finOpts = () => Object.entries(P().finishes || {}).map(([id, f]) => ({ value: id, label: f.label || id }));
  const zoneOpts = () => (P().printZones || []).map((z) => ({ value: z.id, label: z.label || z.id }));

  function general(body, p) {
    body.append(h('div', { class: 'sk-grid' },
      field('Identifiant', S.cur.isNew
        ? h('input', { type: 'text', value: S.cur.id, placeholder: 'ex. bouteille-sport-750', oninput: (e) => { S.cur.id = slug(e.target.value); markDirty(); }, onblur: (e) => { e.target.value = S.cur.id; } })
        : h('input', { type: 'text', value: S.cur.id, disabled: true }), 'Utilisé dans l\'adresse : configurateur?produit=identifiant'),
      field('Nom', text('name')),
      field('Catégorie', select('category', [{ value: '', label: '—' }, ...S.categories.map((c) => ({ value: c.id, label: c.label }))])),
      field('Sous-titre (bandeau)', text('subtitle')),
      field('Accroche de la carte d\'accueil', text('card.subtitle')),
      field('Capacité affichée', text('card.capacity', { placeholder: 'ex. 500 ml' })),
      field('Matière affichée', text('card.material')),
      field('Étiquettes (séparées par des virgules)', h('input', { type: 'text', value: (p.card.tags || []).join(', '), oninput: (e) => { p.card.tags = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); markDirty(); } })),
      field('Ordre sur l\'accueil', number('card.order', { step: 1, placeholder: '0' })),
      field('Vignette (accueil)', mediaInput('card.thumbnail', 'image'), 'Image portrait sur fond transparent (webp ou png).'),
      field('Modèle 3D par défaut', mediaInput('master.model', 'model'), 'Fichier .glb. Une variante peut avoir le sien (onglet Variantes).'),
      field('Rayon du corps (unités du modèle)', number('master.bodyRadius'), 'Sert au placement du marquage. Fourni avec le master 3D.'),
      field('Hauteur totale (unités du modèle)', number('master.totalHeight')),
      field('Variante par défaut', select('defaultSize', sizeOpts())),
      field('Matière par défaut', select('defaultMaterial', matOpts())),
    ));
  }

  /* ---------- briques visuelles (cartes, cases image, interrupteurs) ---------- */
  const SVG = {
    image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>',
    bottle: '<svg viewBox="0 0 40 48"><path d="M16 4h8v6h-8zM16 10h8v2c4 2 6 4 6 8v22a3 3 0 01-3 3H13a3 3 0 01-3-3V20c0-4 2-6 6-8z"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
    cap: '<svg viewBox="0 0 48 48"><path d="M16 22v-9a8 8 0 0116 0v9"/><rect x="12" y="20" width="24" height="12" rx="3"/><rect x="13" y="32" width="22" height="4" rx="1"/></svg>',
    handle: '<svg viewBox="0 0 48 48"><path d="M14 30a10 10 0 0120 0"/><rect x="10" y="30" width="28" height="8" rx="2"/></svg>',
  };
  const METHOD_ICON = {
    laser: '<svg viewBox="0 0 32 32"><path d="M16 3v9M12 8l4 4 4-4"/><path d="M7 26c3-4 15-4 18 0"/><path d="M16 15v6M13 18l3 3 3-3"/></svg>',
    uv: '<svg viewBox="0 0 32 32"><rect x="8" y="5" width="16" height="10" rx="2"/><path d="M11 19l-2 4M16 19v5M21 19l2 4"/></svg>',
    screen: '<svg viewBox="0 0 32 32"><rect x="5" y="7" width="22" height="14" rx="2"/><path d="M9 25h14M12 11h8M12 15h5"/></svg>',
    pad: '<svg viewBox="0 0 32 32"><path d="M10 6h12v6H10zM12 12h8l3 8H9z"/><path d="M8 26h16"/></svg>',
    wrap360: '<svg viewBox="0 0 32 32"><ellipse cx="16" cy="16" rx="11" ry="5"/><path d="M25 12.5l2 3.5-4 .5M7 19.5L5 16l4-.5"/></svg>',
  };
  const resolveUrl = (u) => { if (!u) return ''; try { return new URL(u, A.siteUrl || location.href).href; } catch { return u; } };
  const isHex = (v) => /^#[0-9a-f]{6}$/i.test(v || '');
  const shade = (hex, k) => { // k < 0 assombrit, k > 0 éclaircit
    const n = parseInt((isHex(hex) ? hex : '#888888').slice(1), 16);
    const c = [n >> 16, (n >> 8) & 255, n & 255].map((x) => Math.round(k < 0 ? x * (1 + k) : x + (255 - x) * k));
    return `rgb(${c.join(',')})`;
  };
  // aperçu « bille » d'une finition : brillance selon la rugosité, reflets selon le métal
  const sphere = (hex, f = {}) => {
    const r = Math.min(1, Math.max(0, f.roughness ?? 0.5)); const m = f.metalness ?? 0; const cc = f.clearcoat ?? 0;
    const spot = `radial-gradient(circle at 32% 28%, rgba(255,255,255,${Math.min(0.95, (1 - r) * 0.85 + cc * 0.15).toFixed(2)}) 0, rgba(255,255,255,0) ${Math.round(14 + r * 46)}%)`;
    const body = m > 0.5
      ? `linear-gradient(155deg, ${shade(hex, 0.7)} 0, ${hex} 38%, ${shade(hex, -0.55)} 62%, ${shade(hex, 0.2)} 100%)`
      : `radial-gradient(circle at 40% 35%, ${shade(hex, 0.08)} 0, ${shade(hex, -0.5)} 100%)`;
    return `${spot}, ${body}`;
  };

  function pickMedia(kind, cb) {
    if (A.media) { A.media(kind).then((url) => { if (url) cb(url); }).catch((e) => toast(e.message, true)); return; } // Supabase : stockage « catalog »
    if (!window.wp?.media) { toast('Médiathèque indisponible.', true); return; }
    const f = wp.media({ title: kind === 'model' ? 'Modèle 3D (.glb)' : 'Image', multiple: false, library: kind === 'model' ? {} : { type: 'image' } });
    f.on('select', () => cb(f.state().get('selection').first().toJSON().url));
    f.open();
  }
  // case image : clic = choisir dans la médiathèque ; « × » = retirer
  function imgBox(obj, key, fallback, o = {}) {
    const box = h('div', { class: `sk-img ${o.cls || ''}`, role: 'button', tabindex: '0', title: 'Cliquer pour choisir une image' });
    const draw = () => {
      box.innerHTML = '';
      const u = getP(obj, key);
      if (u) {
        box.append(h('img', { src: resolveUrl(u), alt: '' }),
          h('button', { type: 'button', class: 'sk-img-x', title: 'Retirer l\'image', onclick: (e) => { e.stopPropagation(); setP(obj, key, undefined); markDirty(); draw(); o.after?.(); } }, '×'));
      } else {
        const ph = h('span', { class: 'sk-img-ph' }); ph.innerHTML = fallback || SVG.image;
        box.append(ph, h('small', {}, o.hint || '+ image'));
      }
    };
    const pick = () => pickMedia('image', (url) => { setP(obj, key, url); markDirty(); draw(); o.after?.(); });
    box.addEventListener('click', pick);
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    draw();
    return box;
  }
  // champ lié à un objet quelconque, avec unité éventuelle (€, pcs…)
  function inp(obj, key, o = {}) {
    const get = () => (o.get ? o.get() : getP(obj, key));
    const put = (v) => { o.set ? o.set(v) : setP(obj, key, v); markDirty(); o.after?.(); };
    const isNum = o.type === 'number';
    const i = h('input', { type: isNum ? 'number' : 'text', step: isNum ? (o.step || 'any') : null, min: o.min, value: get() ?? '', class: o.cls,
      placeholder: o.placeholder ?? (isNum ? 'à définir' : ''), 'aria-label': o.label,
      oninput: (e) => put(isNum ? num(e.target.value) : (o.slug ? slug(e.target.value) : e.target.value)),
      onblur: o.slug ? (e) => { e.target.value = get() ?? ''; } : null });
    if (!o.prefix && !o.suffix) return i;
    return h('span', { class: 'sk-unit' }, o.prefix ? h('em', {}, o.prefix) : null, i, o.suffix ? h('em', {}, o.suffix) : null);
  }
  const lab = (label, input, help) => h('label', { class: 'sk-f' }, h('span', {}, label), input, help ? h('small', {}, help) : null);
  function area(obj, key, o = {}) {
    const get = () => (o.get ? o.get() : getP(obj, key));
    return h('textarea', { rows: o.rows || 2, placeholder: o.placeholder || '', oninput: (e) => { o.set ? o.set(e.target.value) : setP(obj, key, e.target.value); markDirty(); } }, get() ?? '');
  }
  function toggle(label, get, set, o = {}) {
    return h('label', { class: 'sk-switch' }, h('input', { type: 'checkbox', checked: !!get(), onchange: (e) => { set(e.target.checked); markDirty(); o.after?.(e.target.checked); } }), h('i'), h('span', {}, label));
  }
  // cases à cocher visuelles (plusieurs choix)
  function chips(options, get, set, o = {}) {
    const cur = new Set(get() || []);
    return h('div', { class: 'sk-chips' }, options.map((op) => {
      const b = h('button', { type: 'button', class: `sk-chip${cur.has(op.value) ? ' on' : ''}`, onclick: () => {
        cur.has(op.value) ? cur.delete(op.value) : cur.add(op.value); b.classList.toggle('on'); set([...cur]); markDirty(); o.after?.();
      } }, op.swatch ? h('i', { style: `background:${op.swatch}` }) : null, op.label);
      return b;
    }));
  }
  // choix unique en boutons
  function seg(options, get, set, o = {}) {
    const wrap = h('div', { class: `sk-seg ${o.cls || ''}` });
    const draw = () => {
      wrap.innerHTML = '';
      options.forEach((op) => {
        const b = h('button', { type: 'button', class: op.value === get() ? 'on' : '', title: op.title || null, onclick: () => { set(op.value); if (!o.silent) markDirty(); draw(); o.after?.(op.value); } });
        if (op.html) b.innerHTML = op.html; else b.textContent = op.label;
        wrap.append(b);
      });
    };
    draw();
    return wrap;
  }
  function slider(obj, key, label, o = {}) {
    const v = getP(obj, key);
    const out = h('output', {}, v ?? '—');
    return h('label', { class: 'sk-range' }, h('span', {}, label), h('input', { type: 'range', min: o.min ?? 0, max: o.max ?? 1, step: o.step ?? 0.01, value: v ?? o.def ?? 0,
      oninput: (e) => { const n = +e.target.value; setP(obj, key, n); out.textContent = n; markDirty(); o.after?.(); } }), out);
  }
  function colorDot(get, set, o = {}) {
    const dot = h('span', { class: 'sk-dot', style: `background:${isHex(get()) ? get() : '#ffffff'}` });
    const txt = h('input', { type: 'text', class: 'sk-hex', value: get() ?? '', placeholder: '#rrggbb', oninput: (e) => { set(e.target.value); if (isHex(e.target.value)) { dot.style.background = e.target.value; pick.value = e.target.value; } markDirty(); o.after?.(); } });
    const pick = h('input', { type: 'color', value: isHex(get()) ? get() : '#000000', oninput: (e) => { set(e.target.value); txt.value = e.target.value; dot.style.background = e.target.value; markDirty(); o.after?.(); } });
    return h('span', { class: 'sk-color' }, h('label', { class: 'sk-dot-wrap', title: 'Choisir la couleur' }, dot, pick), txt);
  }
  // grille de cartes : une carte par ligne + carte « + Ajouter »
  function cards(rows, card, o = {}) {
    const grid = h('div', { class: `sk-cards ${o.cls || ''}` });
    const draw = () => {
      grid.innerHTML = '';
      rows.forEach((r, i) => {
        const c = card(r, i, draw);
        if (o.remove !== false) c.prepend(h('button', { type: 'button', class: 'sk-card-x', title: o.removeLabel || 'Supprimer', onclick: () => {
          if (o.confirm && !confirm(o.confirm)) return;
          o.onRemove ? o.onRemove(r, i) : rows.splice(i, 1); markDirty(); draw(); o.after?.();
        } }, '×'));
        grid.append(c);
      });
      if (o.add !== false) grid.append(h('button', { type: 'button', class: 'sk-tile-add', onclick: () => { const r = o.newRow(); o.onAdd ? o.onAdd(r) : rows.push(r); markDirty(); draw(); o.after?.(); } }, h('b', {}, '+'), h('span', {}, o.addLabel || 'Ajouter')));
    };
    draw();
    return grid;
  }
  const section = (title, help, ...kids) => h('section', { class: 'sk-sec' }, h('h3', {}, title), help ? h('p', { class: 'sk-help' }, help) : null, ...kids);
  const iconOf = (m) => METHOD_ICON[m.id] || METHOD_ICON.uv;
  const methodThumb = (m) => { const s = h('span', { class: 'sk-mthumb' }); if (m.image) s.append(h('img', { src: resolveUrl(m.image), alt: '' })); else s.innerHTML = iconOf(m); return s; };
  const productThumb = (p) => p?.card?.thumbnail || p?.thumbnail || '';

  function variants(body, p) {
    p.sizes = p.sizes || [];
    const thumb = productThumb(p);
    body.append(section('Variantes', 'Une variante = un format (capacité, taille). Chaque variante a ses paliers de prix (onglet Prix & quantités) et peut avoir sa photo et son propre modèle 3D.',
      cards(p.sizes, (s) => {
        s.printZone = s.printZone || {};
        return h('article', { class: 'sk-tile' },
          imgBox(s, 'image', thumb ? `<img src="${resolveUrl(thumb)}" alt="">` : SVG.bottle, { hint: 'Photo de la variante', cls: 'tall' }),
          h('div', { class: 'sk-tile-body' },
            inp(s, 'label', { cls: 'sk-title-in', placeholder: 'Nom de la variante', label: 'Nom' }),
            h('div', { class: 'sk-row2' }, lab('Capacité', inp(s, 'capacity', { placeholder: 'ex. 500 ml' })), lab('Identifiant', inp(s, 'id', { slug: true }))),
            toggle('Confirmée par l\'usine', () => s.confirmed, (v) => { s.confirmed = v; }),
            h('details', { class: 'sk-more' }, h('summary', {}, 'Réglages 3D'),
              h('div', { class: 'sk-row2' }, lab('Zone impr. bas', inp(s, 'printZone.bottom', { type: 'number' })), lab('Zone impr. haut', inp(s, 'printZone.top', { type: 'number' }))),
              lab('Modèle 3D propre', inp(s, 'master.model', { placeholder: 'vide = modèle par défaut' })))));
      }, { newRow: () => ({ id: `v${p.sizes.length + 1}`, label: 'Nouvelle variante', capacity: '', confirmed: false, printZone: { bottom: 0.065, top: 0.825 } }), addLabel: 'Ajouter une variante', confirm: 'Supprimer cette variante ?' })));
  }

  function materials(body, p) {
    p.materials = p.materials || []; p.finishes = p.finishes || {};
    const pr = p.pricing; pr.materialSurcharge = pr.materialSurcharge || {}; pr.finishSurcharge = pr.finishSurcharge || {};
    const finChips = () => Object.entries(p.finishes).map(([id, f]) => ({ value: id, label: f.label || id, swatch: sphere(f.fixedColor || '#2f6fd6', f) }));
    body.append(section('Matières', 'Cliquez sur l\'image pour mettre une photo de la matière (elle s\'affiche aussi dans le configurateur).',
      cards(p.materials, (m) => h('article', { class: 'sk-tile' },
        imgBox(m, 'image', '<span class="sk-steel"></span>', { hint: 'Photo de la matière' }),
        h('div', { class: 'sk-tile-body' },
          inp(m, 'label', { cls: 'sk-title-in', placeholder: 'Nom de la matière', label: 'Nom' }),
          lab('Description client', inp(m, 'desc', { placeholder: 'vide = techniques possibles' })),
          lab('Finitions possibles', chips(finChips(), () => m.finishes, (v) => { m.finishes = v; })),
          lab('Finition par défaut', seg(finChips(), () => m.defaultFinish, (v) => { m.defaultFinish = v; }, { cls: 'wrap' })),
          h('div', { class: 'sk-row2' },
            lab('Supplément', inp(null, '', { type: 'number', suffix: '€ / pièce', get: () => pr.materialSurcharge[m.id], set: (v) => { pr.materialSurcharge[m.id] = v; } })),
            lab('Identifiant', inp(m, 'id', { slug: true }))),
          toggle('Confirmée par l\'usine', () => m.confirmed, (v) => { m.confirmed = v; }))),
      { newRow: () => ({ id: 'matiere', label: 'Nouvelle matière', finishes: Object.keys(p.finishes).slice(0, 1), defaultFinish: Object.keys(p.finishes)[0], confirmed: false }), addLabel: 'Ajouter une matière', confirm: 'Supprimer cette matière ?' })));

    p.materialsOnRequest = p.materialsOnRequest || [];
    body.append(section('Matières sur demande', 'Affichées avec la mention « Sur demande » (non configurables en 3D) : le client les précise dans sa demande de devis.',
      cards(p.materialsOnRequest, (m) => h('article', { class: 'sk-tile sm' },
        imgBox(m, 'image', '<span class="sk-hatch"></span>', { hint: 'Photo' }),
        h('div', { class: 'sk-tile-body' }, inp(m, 'label', { cls: 'sk-title-in', placeholder: 'Nom' }), area(m, 'desc', { placeholder: 'Description' }))),
      { newRow: () => ({ label: 'Nouvelle matière', desc: '' }), addLabel: 'Ajouter une matière sur demande', cls: 'sm' }),
      h('div', { class: 'sk-grid' }, field('Message au clic', text('materialsOnRequestNote', { placeholder: 'ex. Précisez-la dans votre demande de devis.' })))));

    // finitions : objet -> lignes
    const rows = Object.entries(p.finishes).map(([id, f]) => ({ id, ...f }));
    const sync = () => { const o = {}; rows.forEach((r) => { const { id, ...rest } = r; if (id) o[id] = rest; }); p.finishes = o; };
    body.append(section('Finitions', 'La bille montre le rendu (brillance, métal). Les réglages modifient directement l\'aspect dans la 3D.',
      cards(rows, (f) => {
        const ball = h('span', { class: 'sk-ball' });
        const paint = () => { ball.style.background = sphere(f.colorable === false ? (f.fixedColor || '#c8c9c7') : '#2f6fd6', f); sync(); };
        paint();
        return h('article', { class: 'sk-tile' },
          h('div', { class: 'sk-ball-wrap' }, ball),
          h('div', { class: 'sk-tile-body' },
            inp(f, 'label', { cls: 'sk-title-in', placeholder: 'Nom de la finition', after: sync }),
            lab('Supplément', inp(null, '', { type: 'number', suffix: '€ / pièce', get: () => pr.finishSurcharge[f.id], set: (v) => { pr.finishSurcharge[f.id] = v; } })),
            slider(f, 'roughness', 'Mat ↔ brillant (rugosité)', { after: paint }),
            slider(f, 'metalness', 'Métal', { after: paint }),
            slider(f, 'clearcoat', 'Vernis', { after: paint }),
            slider(f, 'transmission', 'Transparence', { after: paint }),
            toggle('Couleur au choix du client', () => f.colorable !== false, (v) => { f.colorable = v; }, { after: paint }),
            lab('Couleur fixe (sinon)', colorDot(() => f.fixedColor, (v) => { f.fixedColor = v; }, { after: paint })),
            lab('Identifiant', inp(f, 'id', { slug: true, after: sync }))));
      }, { newRow: () => ({ id: `finition${rows.length + 1}`, label: 'Nouvelle finition', roughness: 0.5, metalness: 0, clearcoat: 0, colorable: true }), addLabel: 'Ajouter une finition',
        confirm: 'Supprimer cette finition ?', after: sync, onAdd: (r) => { rows.push(r); sync(); }, onRemove: (r, i) => { rows.splice(i, 1); sync(); } })));
  }

  function colors(body, p) {
    p.colors.catalog = p.colors.catalog || []; p.colors.defaults = p.colors.defaults || {};
    p.ringFinishes = p.ringFinishes || []; const pr = p.pricing; pr.ringSurcharge = pr.ringSurcharge || {};
    body.append(section('Nuancier', 'Couleurs proposées au client pour le corps, le bouchon et l\'anse. Cliquez sur la pastille pour changer la teinte.',
      cards(p.colors.catalog, (c) => h('article', { class: 'sk-swatch' },
        h('label', { class: 'sk-swatch-dot', style: `background:${isHex(c.hex) ? c.hex : '#888'}` },
          h('input', { type: 'color', value: isHex(c.hex) ? c.hex : '#888888', oninput: (e) => { c.hex = e.target.value; e.target.parentNode.style.background = c.hex; e.target.closest('.sk-swatch').querySelector('.sk-hex').value = c.hex; markDirty(); } })),
        inp(c, 'label', { cls: 'sk-title-in', placeholder: 'Nom' }),
        inp(c, 'hex', { cls: 'sk-hex', placeholder: '#rrggbb', after: () => { if (isHex(c.hex)) body.querySelectorAll('.sk-swatch-dot')[p.colors.catalog.indexOf(c)].style.background = c.hex; } }),
        inp(c, 'id', { slug: true, cls: 'sk-id', placeholder: 'identifiant' })),
      { newRow: () => ({ id: `couleur-${p.colors.catalog.length + 1}`, label: 'Nouvelle couleur', hex: '#888888' }), addLabel: 'Ajouter une couleur', cls: 'swatches' })));

    body.append(section('Couleurs par défaut', null,
      h('div', { class: 'sk-cards defaults' }, ['body', 'cap', 'handle'].map((k) => h('article', { class: 'sk-tile sm' },
        (() => { const s = h('span', { class: 'sk-part', style: `color:${p.colors.defaults[k] || '#888'}` }); s.innerHTML = { body: SVG.bottle, cap: SVG.cap, handle: SVG.handle }[k]; return s; })(),
        h('div', { class: 'sk-tile-body' }, h('b', {}, { body: 'Corps', cap: 'Bouchon', handle: 'Anse' }[k]),
          colorDot(() => p.colors.defaults[k], (v) => { p.colors.defaults[k] = v; }, { after: () => { body.querySelectorAll('.sk-part')[['body', 'cap', 'handle'].indexOf(k)].style.color = p.colors.defaults[k]; } }))))),
      h('div', { class: 'sk-grid' }, field('Supplément couleur personnalisée (Pantone)', inp(p, 'pricing.customColorSurcharge', { type: 'number', suffix: '€ / pièce' }), 'Vide = pas de supplément affiché.'))));

    body.append(section('Bague métallique', null,
      cards(p.ringFinishes, (r) => {
        const ball = h('span', { class: 'sk-ball' });
        const paint = () => { ball.style.background = sphere(r.color || '#cccccc', r); };
        paint();
        return h('article', { class: 'sk-tile' },
          h('div', { class: 'sk-ball-wrap' }, ball),
          h('div', { class: 'sk-tile-body' },
            inp(r, 'label', { cls: 'sk-title-in', placeholder: 'Nom' }),
            lab('Couleur', colorDot(() => r.color, (v) => { r.color = v; }, { after: paint })),
            slider(r, 'metalness', 'Métal', { after: paint }),
            slider(r, 'roughness', 'Rugosité', { after: paint }),
            lab('Supplément', inp(null, '', { type: 'number', suffix: '€ / pièce', get: () => pr.ringSurcharge[r.id], set: (v) => { pr.ringSurcharge[r.id] = v; } })),
            toggle('Confirmée par l\'usine', () => r.confirmed !== false, (v) => { r.confirmed = v; }),
            lab('Identifiant', inp(r, 'id', { slug: true }))));
      }, { newRow: () => ({ id: 'bague', label: 'Nouvelle finition', color: '#cccccc', metalness: 1, roughness: 0.2 }), addLabel: 'Ajouter une finition de bague', confirm: 'Supprimer cette finition ?' })));
  }

  function marking(body, p) {
    p.printingMethods = p.printingMethods || []; p.printZones = p.printZones || []; p.rules = p.rules || {};
    p.rules.methodsByMaterial = p.rules.methodsByMaterial || {}; p.rules.zonesByMethod = p.rules.zonesByMethod || {};
    const pr = p.pricing; pr.methodUnitPrice = pr.methodUnitPrice || {}; pr.setupFee = pr.setupFee || {};
    pr.colorUnitPrice = pr.colorUnitPrice || {}; pr.methodMoq = pr.methodMoq || {};
    const matsOf = (mid) => Object.entries(p.rules.methodsByMaterial).filter(([, ms]) => ms.includes(mid)).map(([m]) => m);
    const setMats = (mid, mats) => { (p.materials || []).forEach((m) => { const l = new Set(p.rules.methodsByMaterial[m.id] || []); mats.includes(m.id) ? l.add(mid) : l.delete(mid); p.rules.methodsByMaterial[m.id] = [...l]; }); };
    body.append(section('Techniques de marquage', 'Une carte par technique. Cliquez sur l\'icône pour mettre une photo d\'exemple (affichée dans le configurateur). Prix vide = sur devis. Prix dégressif par quantité : onglet « Prix & quantités ».',
      cards(p.printingMethods, (m) => {
        const colorBox = h('div', { class: 'sk-percolor', hidden: !m.perColor },
          h('div', { class: 'sk-row2' },
            lab('Couleurs max', inp(null, '', { type: 'number', step: 1, placeholder: 'illimité', get: () => (typeof m.maxColors === 'number' ? m.maxColors : null), set: (v) => { m.maxColors = v; } })),
            lab('Couleur en plus', inp(null, '', { type: 'number', suffix: '€ / pièce', get: () => pr.colorUnitPrice[m.id], set: (v) => { pr.colorUnitPrice[m.id] = v; } }))),
          h('small', { class: 'sk-help' }, 'Le calage est compté pour chaque couleur.'));
        return h('article', { class: 'sk-tile method' },
          h('div', { class: 'sk-mhead' },
            imgBox(m, 'image', iconOf(m), { hint: 'Photo', cls: 'icon' }),
            h('div', {}, inp(m, 'label', { cls: 'sk-title-in', placeholder: 'Nom de la technique' }),
              seg([{ value: 'print', label: 'Impression' }, { value: 'engrave', label: 'Gravure' }], () => m.render || 'print', (v) => { m.render = v; }, { cls: 'mini' }))),
          h('div', { class: 'sk-tile-body' },
            h('div', { class: 'sk-price-pair' },
              lab('Prix du marquage', inp(null, '', { type: 'number', suffix: '€ / pièce', get: () => pr.methodUnitPrice[m.id], set: (v) => { pr.methodUnitPrice[m.id] = v; } })),
              lab('Frais de calage', inp(null, '', { type: 'number', suffix: '€', get: () => pr.setupFee[m.id], set: (v) => { pr.setupFee[m.id] = v; } }))),
            lab('Minimum pour cette technique', inp(null, '', { type: 'number', step: 1, suffix: 'pcs', placeholder: '—', get: () => pr.methodMoq[m.id], set: (v) => { pr.methodMoq[m.id] = v; } })),
            toggle('Prix au nombre de couleurs (sérigraphie, tampographie)', () => m.perColor, (v) => { m.perColor = v; }, { after: (v) => { colorBox.hidden = !v; } }),
            colorBox,
            lab('Matières compatibles', chips((p.materials || []).map((x) => ({ value: x.id, label: x.label || x.id })), () => matsOf(m.id), (v) => setMats(m.id, v))),
            lab('Zones possibles', chips((p.printZones || []).map((z) => ({ value: z.id, label: z.label || z.id })), () => p.rules.zonesByMethod[m.id] || [], (v) => { p.rules.zonesByMethod[m.id] = v; })),
            h('details', { class: 'sk-more' }, h('summary', {}, 'Texte affiché au client'),
              lab('Description', area(m, 'desc', { rows: 3 })),
              lab('Avantages (un par ligne)', area(null, '', { rows: 3, get: () => (m.benefits || []).join('\n'), set: (v) => { m.benefits = v.split(/\n|;/).map((x) => x.trim()).filter(Boolean); } })),
              lab('Identifiant', inp(m, 'id', { slug: true })))));
      }, { newRow: () => ({ id: `technique-${p.printingMethods.length + 1}`, label: 'Nouvelle technique', render: 'print', maxColors: null }), addLabel: 'Ajouter une technique', confirm: 'Supprimer cette technique ?', cls: 'wide' })));

    body.append(section('Zones d\'impression', 'La bande orange montre la partie du tour de la bouteille couverte par la zone.',
      cards(p.printZones, (z) => {
        const band = h('i'); const wrapBand = h('i'); // la bouteille est ronde : une zone qui dépasse un bord revient de l'autre côté
        const paint = () => {
          const w = Math.min(1, Math.max(0, z.widthRatio ?? 0.3)); const a = (z.centerU ?? 0.5) - w / 2;
          band.style.left = `${a * 100}%`; band.style.width = `${w * 100}%`;
          wrapBand.hidden = a >= 0 && a + w <= 1;
          wrapBand.style.left = `${(a < 0 ? a + 1 : a - 1) * 100}%`; wrapBand.style.width = `${w * 100}%`;
        };
        paint();
        return h('article', { class: 'sk-tile sm' },
          h('div', { class: 'sk-tile-body' },
            inp(z, 'label', { cls: 'sk-title-in', placeholder: 'Nom de la zone' }),
            h('div', { class: 'sk-zonebar' }, band, wrapBand, h('span', { class: 'l' }, 'dos'), h('span', { class: 'c' }, 'face'), h('span', { class: 'r' }, 'dos')),
            slider(z, 'widthRatio', 'Largeur (part du tour)', { after: paint }),
            slider(z, 'centerU', 'Position (0 = dos, 0,5 = face)', { after: paint }),
            lab('Identifiant', inp(z, 'id', { slug: true }))));
      }, { newRow: () => ({ id: `zone-${p.printZones.length + 1}`, label: 'Nouvelle zone', widthRatio: 0.3, centerU: 0.5 }), addLabel: 'Ajouter une zone', confirm: 'Supprimer cette zone ?' })));
  }

  // paliers en cases : « à partir de N pcs » -> prix / pièce
  function tierTiles(rows, o = {}) {
    rows.sort((a, b) => (a.min ?? 0) - (b.min ?? 0));
    return cards(rows, (t) => h('article', { class: `sk-tier${t.popular ? ' pop' : ''}` },
      h('span', { class: 'sk-tier-q' }, 'à partir de'),
      inp(t, 'min', { type: 'number', step: 1, suffix: 'pcs', placeholder: '100', after: o.after }),
      inp(t, 'unit', { type: 'number', suffix: '€ / pièce', cls: 'sk-big', after: o.after }),
      o.popular ? h('button', { type: 'button', class: `sk-star${t.popular ? ' on' : ''}`, title: 'Afficher « Le plus choisi »', onclick: (e) => {
        t.popular = !t.popular; e.currentTarget.classList.toggle('on', t.popular); e.currentTarget.closest('.sk-tier').classList.toggle('pop', t.popular); markDirty();
      } }, (() => { const s = h('span'); s.innerHTML = SVG.star; return s; })(), 'Le plus choisi') : null),
    { newRow: () => ({ min: rows.length ? Math.round((rows.at(-1).min || 100) * 2) : 100, unit: null, ...(o.popular ? { popular: false } : {}) }), addLabel: o.addLabel || 'Ajouter un palier', cls: 'tiers', after: o.after });
  }

  function pricing(body, p) {
    const pr = p.pricing; pr.tiers = pr.tiers || {};
    p.production = p.production || {};
    const sim = h('div', { class: 'sk-sim' });
    const drawSim = () => simulate(sim, p);
    body.append(h('div', { class: 'sk-grid' },
      field('Devise', select('pricing.currency', [{ value: 'EUR', label: 'EUR (€)' }, { value: 'USD', label: 'USD ($)' }, { value: 'GBP', label: 'GBP (£)' }, { value: 'CHF', label: 'CHF' }], { after: drawSim })),
      field('Affichage du prix', select('pricing.priceMode', [{ value: 'instant', label: 'Prix instantané' }, { value: 'estimated', label: 'Prix estimé (confirmé ensuite)' }])),
      field('Minimum de commande (MOQ)', number('quantity.moq', { step: 1, placeholder: 'vide = premier palier', after: drawSim })),
      field('Quantité proposée par défaut', number('quantity.default', { step: 1, placeholder: '100' })),
      field('Délai de production', text('production.leadTime', { placeholder: 'ex. 15 jours ouvrés' })),
      field('Mention des prix', select('pricing.taxLabel', [{ value: '', label: 'Aucune' }, { value: 'HT', label: 'HT' }, { value: 'TTC', label: 'TTC' }]))));

    const thumb = productThumb(p);
    (p.sizes || []).forEach((s) => {
      pr.tiers[s.id] = pr.tiers[s.id] || [];
      const others = (p.sizes || []).filter((o) => o.id !== s.id && (pr.tiers[o.id] || []).length);
      const pic = s.image || thumb;
      body.append(h('section', { class: 'sk-sec sk-band' },
        h('div', { class: 'sk-band-head' },
          pic ? h('img', { class: 'sk-band-img', src: resolveUrl(pic), alt: '' }) : (() => { const x = h('span', { class: 'sk-band-img' }); x.innerHTML = SVG.bottle; return x; })(),
          h('div', {}, h('h3', {}, `Prix du produit nu — ${s.label || s.id}`), h('p', { class: 'sk-help' }, 'Prix par pièce selon la quantité, sans marquage. Étoile = badge « Le plus choisi ». Prix vide = sur devis.')),
          others.length ? h('select', { onchange: (e) => { if (!e.target.value) return; pr.tiers[s.id] = clone(pr.tiers[e.target.value]); markDirty(); viewEdit(); } },
            h('option', { value: '' }, 'Copier les paliers de…'), others.map((o) => h('option', { value: o.id }, o.label || o.id))) : null),
        tierTiles(pr.tiers[s.id], { popular: true, after: drawSim })));
    });

    pr.methodTiers = pr.methodTiers || {};
    body.append(h('section', { class: 'sk-sec' }, h('h3', {}, 'Prix du marquage par quantité (optionnel)'),
      h('p', { class: 'sk-help' }, 'Rempli pour une technique, il remplace son prix unique (onglet Marquage). Le premier palier sert aussi de minimum pour cette technique.'),
      h('div', { class: 'sk-mtiers' }, (p.printingMethods || []).map((m) => {
        pr.methodTiers[m.id] = pr.methodTiers[m.id] || [];
        const single = pr.methodUnitPrice?.[m.id];
        return h('div', { class: 'sk-mtier' },
          h('div', { class: 'sk-mtier-head' }, methodThumb(m), h('b', {}, m.label || m.id),
            h('small', {}, pr.methodTiers[m.id].length ? 'prix par quantité' : (single != null ? `prix unique : ${money(single, pr.currency)} / pièce` : 'sur devis'))),
          tierTiles(pr.methodTiers[m.id], { addLabel: 'Palier de marquage', after: drawSim }));
      }))));
    body.append(h('section', { class: 'sk-sec sk-simsec' }, h('h3', {}, 'Simulation du prix client'), sim));
    drawSim();
  }

  // simulation avec le moteur de prix du configurateur lui-même (js/pricing.js) : mêmes règles partout
  let engine = null;
  const loadEngine = () => (engine ||= import(A.pricingUrl || new URL('../js/pricing.js', document.currentScript?.src || location.href).href));
  const SIM = { method: null, colors: 1 };
  function simulate(box, p) {
    if (!box.childNodes.length) box.innerHTML = '<p class="sk-help">Calcul…</p>';
    loadEngine().then(({ computePrice, printColorRange }) => {
      const pr = p.pricing || {}; const cur = pr.currency || 'EUR'; const tax = pr.taxLabel ? ` ${pr.taxLabel}` : '';
      const mat = p.defaultMaterial || p.materials?.[0]?.id;
      const fin = p.materials?.find((m) => m.id === mat)?.defaultFinish;
      if (!SIM.method || !(p.printingMethods || []).some((m) => m.id === SIM.method)) SIM.method = p.printingMethods?.[0]?.id;
      const range = printColorRange(p, SIM.method);
      if (range && SIM.colors > range.max) SIM.colors = range.max;
      const base = { material: mat, finish: fin, colors: { ...(p.colors?.defaults || {}), ring: p.colors?.defaults?.ring || p.ringFinishes?.[0]?.id }, zone: null, method: SIM.method, printColors: range ? SIM.colors : 1, customColor: false };
      box.innerHTML = '';
      box.append(h('div', { class: 'sk-simctl' },
        h('div', {}, h('span', { class: 'sk-label' }, 'Technique'),
          seg((p.printingMethods || []).map((m) => ({ value: m.id, title: m.label, html: `${m.image ? `<img src="${resolveUrl(m.image)}" alt="">` : iconOf(m)}<span>${(m.label || m.id).replace(/[<>&"]/g, '')}</span>` })),
            () => SIM.method, (v) => { SIM.method = v; simulate(box, p); }, { cls: 'icons', silent: true })),
        range ? h('div', {}, h('span', { class: 'sk-label' }, 'Couleurs du logo'),
          seg(Array.from({ length: range.max }, (_, i) => ({ value: i + 1, label: String(i + 1) })), () => SIM.colors, (v) => { SIM.colors = v; simulate(box, p); }, { cls: 'mini', silent: true })) : null));
      (p.sizes || []).forEach((s) => {
        const mins = [...new Set([...(pr.tiers?.[s.id] || []).map((t) => +t.min), ...((pr.methodTiers || {})[SIM.method] || []).map((t) => +t.min)].filter((x) => x > 0))].sort((a, b) => a - b);
        box.append(h('div', { class: 'sk-sub' }, s.label || s.id));
        if (!mins.length) { box.append(h('p', { class: 'sk-help' }, 'Ajoutez des paliers pour voir les prix.')); return; }
        box.append(h('div', { class: 'sk-simgrid' }, mins.map((q) => {
          const plain = computePrice(p, { ...base, size: s.id, quantity: q, hasArtwork: false });
          const marked = computePrice(p, { ...base, size: s.id, quantity: q, hasArtwork: true });
          const ok = marked.status !== 'factory';
          const note = ok ? '' : (marked.belowMoq ? `Minimum ${marked.moq} pcs` : `À renseigner : ${marked.reasons.join(', ')}`);
          return h('article', { class: `sk-simcard${ok ? '' : ' warn'}` },
            h('span', { class: 'sk-simq' }, `${q} pcs`),
            h('b', { class: 'sk-simu' }, ok ? money(marked.unit, cur) : 'Sur devis'), h('small', {}, ok ? `par pièce marquée${tax}` : ''),
            h('dl', {}, h('dt', {}, 'Produit nu'), h('dd', {}, money(plain.unit, cur)), h('dt', {}, 'Total'), h('dd', {}, ok ? money(marked.total, cur) : '—')),
            note ? h('p', { class: 'sk-simnote' }, note) : null);
        })));
      });
    }).catch((e) => { box.innerHTML = `<p class="sk-help warn">Simulation indisponible : ${e.message}</p>`; });
  }

  function advanced(body, p) {
    const ta = h('textarea', { class: 'sk-json', spellcheck: 'false' });
    ta.value = JSON.stringify(p, null, 2);
    body.append(h('p', { class: 'sk-help' }, 'Fiche complète du produit. Pour les réglages non couverts par les onglets (rendu 3D, références, notes).'), ta,
      h('div', { class: 'sk-inline' },
        h('button', { class: 'button', onclick: () => { try { S.cur.product = JSON.parse(ta.value); markDirty(); toast('JSON appliqué : pensez à enregistrer.'); } catch (e) { toast(`JSON invalide : ${e.message}`, true); } } }, 'Appliquer le JSON'),
        h('button', { class: 'button', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(P(), null, 2)], { type: 'application/json' })), download: `${S.cur.id || 'produit'}.json` }); a.click(); } }, 'Télécharger le JSON')));
  }

  /* ---------- démarrage ---------- */
  loadList().then(viewList).catch((e) => { root.textContent = `Impossible de charger le configurateur : ${e.message}`; });
})();
