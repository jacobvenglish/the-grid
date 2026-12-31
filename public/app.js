// The Grid: frontend (phase 1)
// Plain JavaScript, no framework. Everything the app does on the page lives here.

const $ = (sel) => document.querySelector(sel);

const state = {
  items: [],
  tags: [],
  total: 0,
  q: '',
  tag: '',
  selectedId: null,
};

// ---------- small helpers ----------

// Phones and small tablets, including a phone held sideways. Keep in step with style.css.
const phone = window.matchMedia('(max-width: 900px), (pointer: coarse) and (max-height: 500px)');

// Builds an element. Text always goes in as textContent, so nothing is ever run as HTML.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

async function api(path, options = {}) {
  const res = await fetch(path, options);
  if (res.status === 401 || res.status === 403) {
    location.reload(); // signed out: let Access show the login page
    throw new Error('Signed out');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function setStatus(text) { $('#status').textContent = text; }

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function shortDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).toUpperCase();
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

// ---------- loading ----------

let loadCount = 0;

async function loadItems() {
  const thisLoad = ++loadCount;
  const params = new URLSearchParams();
  if (state.q) params.set('q', state.q);
  if (state.tag) params.set('tag', state.tag);
  setStatus('LOADING');
  const items = await api(`/api/items?${params}`);
  if (thisLoad !== loadCount) return; // a newer search already started, skip this one
  state.items = items;
  renderGrid();
  renderFilters();
}

async function loadTags() {
  const data = await api('/api/tags');
  state.tags = data.tags;
  state.total = data.total;
  renderTags();
}

async function refresh() {
  await Promise.all([loadItems(), loadTags()]);
}

// ---------- rendering ----------

// On phones, cards go into the shortest column so the newest are always at the top.
// Returns 0 on bigger screens, where style.css lays out the columns.
function columnCount() {
  if (!phone.matches) return 0;
  return Math.max(2, Math.floor(window.innerWidth / 200));
}

let shownColumns = 0;

function renderGrid() {
  const grid = $('#grid');
  grid.replaceChildren();
  shownColumns = columnCount();
  const cols = Array.from({ length: shownColumns }, () => ({ node: el('div', { class: 'col' }), height: 0 }));
  grid.append(...cols.map((c) => c.node));
  for (const item of state.items) {
    // Phones load the small version. Bigger screens load the full image, so dragging
    // one straight into Figma or Illustrator still gives you full quality.
    const img = el('img', {
      src: (phone.matches && item.thumb_url) || item.url,
      alt: item.filename,
      loading: 'lazy',
      decoding: 'async',
      width: item.width || undefined,
      height: item.height || undefined,
      onload: (e) => addMissingThumb(item, e.target),
    });
    const caption = el('span', { class: 'cap' },
      el('span', { text: item.tags[0] || 'untagged' }),
      el('span', { text: hostOf(item.source_url) || shortDate(item.created_at) }),
    );
    const card = el('button', {
      class: 'card' + (item.id === state.selectedId ? ' sel' : ''),
      'data-id': item.id,
      'aria-label': `Open ${item.filename}`,
      onclick: () => select(item.id),
    }, img, caption);
    if (cols.length) {
      const col = cols.reduce((a, b) => (b.height < a.height ? b : a));
      col.node.append(card);
      col.height += (item.width && item.height ? item.height / item.width : 1) + 0.2;
    } else {
      grid.append(card);
    }
  }
  const filtered = state.q || state.tag;
  $('#empty').hidden = state.items.length > 0;
  $('#empty').querySelector('p:last-child').textContent = filtered
    ? 'No matches. Try fewer words or clear the filter.'
    : phone.matches ? 'Tap + ADD to start your library.' : 'Drop some images in to start your library.';
  setStatus(`${state.items.length} ITEM${state.items.length === 1 ? '' : 'S'} · NEWEST FIRST`);
}

function renderTags() {
  $('#totalCount').textContent = state.total.toLocaleString();
  $('#allLink').classList.toggle('on', !state.tag);
  const list = $('#tagList');
  list.replaceChildren();
  if (!state.tags.length) {
    list.append(el('p', { class: 'empty-note', text: 'Tags you add show up here.' }));
    return;
  }
  for (const t of state.tags) {
    list.append(el('button', {
      class: 'side-link' + (t.name === state.tag ? ' on' : ''),
      onclick: () => setTag(t.name === state.tag ? '' : t.name),
    }, el('span', { text: t.name }), el('span', { class: 'mono count', text: t.count })));
  }
}

function renderFilters() {
  const box = $('#activeFilters');
  box.replaceChildren();
  if (state.tag) {
    box.append(el('button', { class: 'chip on', onclick: () => setTag(''), 'aria-label': `Remove filter ${state.tag}` }, `${state.tag} ×`));
  }
  if (state.q) {
    box.append(el('button', { class: 'chip', onclick: clearSearch, 'aria-label': 'Clear search' }, `"${state.q}" ×`));
  }
  if (!state.tag && !state.q) {
    box.append(el('span', { class: 'mono', style: 'color:#999', text: 'NONE' }));
  }
}

// ---------- filters ----------

function setTag(name) {
  state.tag = name;
  loadItems();
  renderTags();
  if (phone.matches) {
    window.scrollTo(0, 0);
    $('.side .side-link.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
}

function clearSearch() {
  state.q = '';
  $('#search').value = '';
  loadItems();
}

$('#search').addEventListener('input', debounce((e) => {
  state.q = e.target.value.trim();
  loadItems();
}, 250));

// The keyboard's search key puts the keyboard away so you can see the results.
$('#search').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });

$('#allLink').addEventListener('click', () => setTag(''));

// Turning the phone sideways changes how many columns fit.
window.addEventListener('resize', () => { if (columnCount() !== shownColumns) renderGrid(); });

// ---------- detail panel ----------

// On phones an open image replaces the page instead of floating over it, so Safari's
// toolbar can't cut the bottom off. This remembers where you were in the library.
let libraryScroll = 0;
if (phone.matches) history.scrollRestoration = 'manual';

function select(id) {
  finishEditing();
  if ($('#panel').hidden) libraryScroll = window.scrollY;
  state.selectedId = id;
  document.querySelectorAll('.card').forEach((c) => c.classList.toggle('sel', c.dataset.id === id));
  renderPanel();
  $('#panel').scrollTop = 0;
  if (phone.matches) window.scrollTo(0, 0);
  // On phones the panel fills the screen, so the back button or back swipe should close it.
  if (phone.matches && !history.state?.panel) history.pushState({ panel: true }, '');
}

// Leaving a field is what saves it, so do that before the panel changes or closes.
function finishEditing() {
  if ($('#panel').contains(document.activeElement)) document.activeElement.blur();
}

function hidePanel() {
  finishEditing();
  const wasOpen = !$('#panel').hidden;
  state.selectedId = null;
  $('#panel').hidden = true;
  document.body.classList.remove('panel-open');
  if (phone.matches && wasOpen) {
    window.scrollTo(0, libraryScroll);
    document.querySelector('.card.sel')?.scrollIntoView({ block: 'nearest' });
  }
  document.querySelectorAll('.card.sel').forEach((c) => c.classList.remove('sel'));
}

function closePanel() {
  hidePanel();
  if (history.state?.panel) history.back();
}

window.addEventListener('popstate', () => {
  if (!state.selectedId || history.state?.panel) return;
  // With the crop screen open, going back closes that and leaves the image open.
  if ($('#editor').open) {
    history.pushState({ panel: true }, '');
    if (!editor.saving) $('#editor').close();
    return;
  }
  hidePanel();
});

function currentItem() {
  return state.items.find((i) => i.id === state.selectedId);
}

// Moves to the next (1) or previous (-1) image in the current view.
function step(by) {
  const next = state.items[state.items.findIndex((i) => i.id === state.selectedId) + by];
  if (next) select(next.id);
}

// Swipe left or right on the image to move between items.
function addSwipe(node) {
  let start = null;
  node.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    const nearEdge = t.clientX < 24 || t.clientX > window.innerWidth - 24; // leave the phone's back swipe alone
    start = e.touches.length === 1 && !nearEdge ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true });
  node.addEventListener('touchend', (e) => {
    if (!start || !phone.matches) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    start = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  });
}

async function save(item, changes) {
  const flag = $('#savedFlag');
  if (flag) flag.textContent = 'SAVING';
  try {
    const updated = await api(`/api/items/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(changes),
    });
    Object.assign(item, updated);
    if (flag) flag.textContent = 'SAVED';
    if ('tags' in changes) {
      if (item.id === state.selectedId) renderItemTags(item);
      renderGrid();
      loadTags();
    }
    return true;
  } catch (e) {
    const message = `NOT SAVED: ${e.message}`.toUpperCase();
    if (flag?.isConnected && item.id === state.selectedId) flag.textContent = message;
    else setStatus(message);
    return false;
  }
}

// Redraws only the tag chips, so the keyboard stays open while you add several.
function renderItemTags(item) {
  const box = $('#itemTags');
  if (!box) return;
  box.hidden = !item.tags.length;
  box.replaceChildren(...item.tags.map((t) =>
    el('span', { class: 'tag' }, t,
      el('button', { 'aria-label': `Remove tag ${t}`, onclick: () => save(item, { tags: item.tags.filter((x) => x !== t) }) }, '×'))
  ));
}

// A crop can be saved as a different file type than the original, so match the ending to it.
function downloadName(item) {
  if (!item.edit) return item.filename;
  return `${item.filename.replace(/\.[a-z0-9]{2,4}$/i, '')}.${item.url.split('.').pop()}`;
}

// Opens the phone's share menu with the actual image, for Save to Photos, AirDrop, Messages and so on.
async function shareItem(item) {
  try {
    const blob = await (await fetch(item.url)).blob();
    const file = new File([blob], downloadName(item), { type: blob.type });
    if (!navigator.canShare?.({ files: [file] })) throw new Error('this file type cannot be shared here');
    await navigator.share({ files: [file] });
  } catch (e) {
    if (e.name !== 'AbortError') alert(`Could not share: ${e.message}`);
  }
}

function renderPanel() {
  const item = currentItem();
  const panel = $('#panel');
  if (!item) { panel.hidden = true; return; }

  const addTags = async (input) => {
    const names = input.value.split(',').map((s) => s.trim()).filter(Boolean);
    if (!names.length) return;
    const typed = input.value;
    input.value = '';
    const ok = await save(item, { tags: [...item.tags, ...names] });
    if (!ok && !input.value) input.value = typed;
  };

  const tagInput = el('input', {
    type: 'text',
    placeholder: 'Add a tag, press Enter',
    'aria-label': 'Add a tag',
    autocomplete: 'off',
    autocapitalize: 'none',
    enterkeyhint: 'done',
    onkeydown: (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addTags(e.target);
      }
      if (e.key === 'Backspace' && !e.repeat && !e.target.value && item.tags.length) {
        save(item, { tags: item.tags.slice(0, -1) });
      }
    },
    // Phone keyboards don't report which key was pressed, so watch for the comma itself.
    oninput: (e) => { if (e.target.value.includes(',')) addTags(e.target); },
  });

  const source = item.source_url;
  const meta = el('div', { class: 'meta' },
    `SAVED ${shortDate(item.created_at)}`,
    item.width ? ` · ${item.width}×${item.height}` : '',
    item.edit ? ' · CROPPED' : '',
    source ? ' · ' : '',
    source ? el('a', { href: source, target: '_blank', rel: 'noopener noreferrer', text: hostOf(source) || 'SOURCE' }) : '',
  );

  const preview = el('img', { class: 'preview', src: item.url, alt: item.filename });
  addSwipe(preview);

  const index = state.items.indexOf(item);
  const canShare = phone.matches && navigator.share && navigator.canShare;

  panel.replaceChildren(el('div', { class: 'panel-wrap' },
    el('div', { class: 'panel-bar mono' },
      el('button', { 'aria-label': 'Previous image', disabled: index === 0, onclick: () => step(-1) }, '←'),
      el('button', { 'aria-label': 'Next image', disabled: index === state.items.length - 1, onclick: () => step(1) }, '→'),
      el('span', { text: `${index + 1} / ${state.items.length}` }),
    ),
    el('button', { class: 'close', 'aria-label': 'Close', onclick: closePanel }, '×'),
    preview,
    el('div', { class: 'inner' },
      el('div', { class: 'row' },
        el('input', {
          class: 'name', type: 'text', value: item.filename, 'aria-label': 'Filename',
          autocapitalize: 'none', enterkeyhint: 'done',
          onchange: (e) => save(item, { filename: e.target.value }),
          onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
        }),
        meta,
      ),
      el('div', { class: 'row' },
        el('div', { class: 'label mono', text: 'TAGS' }),
        el('div', { class: 'tags', id: 'itemTags' }),
        el('div', { class: 'tag-entry' },
          tagInput,
          // Keeps focus in the field, so tapping ADD doesn't close the keyboard.
          el('button', { class: 'btn', onpointerdown: (e) => e.preventDefault(), onclick: () => addTags(tagInput) }, 'ADD'),
        ),
      ),
      el('div', { class: 'row' },
        el('label', { class: 'label mono', for: 'note', text: 'NOTE' }),
        el('textarea', {
          id: 'note', placeholder: 'Why you saved it, where it could go',
          onchange: (e) => save(item, { note: e.target.value }),
        }, item.note),
      ),
      el('div', { class: 'row' },
        el('label', { class: 'label mono', for: 'source', text: 'SOURCE LINK' }),
        el('input', {
          id: 'source', type: 'url', value: source, placeholder: 'https://', enterkeyhint: 'done',
          onchange: (e) => save(item, { source_url: e.target.value }),
          onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
        }),
      ),
      el('div', { class: 'saved', id: 'savedFlag' }),
      el('div', { class: 'actions' },
        canShare ? el('button', { class: 'btn primary wide', onclick: () => shareItem(item) }, 'SHARE OR SAVE TO PHOTOS') : '',
        canEdit(item) ? el('button', { class: 'btn', onclick: () => openEditor(item) }, 'CROP + ROTATE') : '',
        el('a', { class: canShare ? 'btn' : 'btn primary', href: item.url, download: downloadName(item), text: 'DOWNLOAD' }),
        el('a', { class: 'btn', href: item.url, target: '_blank', rel: 'noopener', text: 'OPEN FULL' }),
        el('button', { class: 'btn danger', onclick: () => removeItem(item) }, 'DELETE'),
      ),
    ),
  ));
  renderItemTags(item);
  panel.hidden = false;
  document.body.classList.add('panel-open');
}

async function removeItem(item) {
  if (!confirm(`Delete ${item.filename}? This can't be undone.`)) return;
  try {
    await api(`/api/items/${item.id}`, { method: 'DELETE' });
    closePanel();
    await refresh();
  } catch (e) {
    alert(`Could not delete: ${e.message}`);
  }
}

document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return; // Escape closes the dialog first
  if (e.key === 'Escape' && state.selectedId) closePanel();
});

// ---------- thumbnails ----------

const THUMB_WIDTH = 640;

// GIFs would lose their animation and SVGs their vectors, so those are left as they are.
function canEdit(item) {
  return !['image/gif', 'image/svg+xml'].includes(item.mime);
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('the image is too large for this device'))), type, quality);
  });
}

async function makeThumb(source, width, height) {
  const scale = Math.min(1, THUMB_WIDTH / width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await toBlob(canvas, 'image/webp', 0.8);
  // Safari can't write WebP and hands back a PNG, so use JPEG there.
  return blob.type === 'image/webp' ? blob : toBlob(canvas, 'image/jpeg', 0.8);
}

// Images saved before thumbnails existed get one the first time they show up in the grid.
// The full image has just loaded at that point, so nothing extra is downloaded.
const thumbTried = new Set();
let thumbQueue = Promise.resolve();

function addMissingThumb(item, img) {
  if (item.thumb_url || item.edit || !canEdit(item) || thumbTried.has(item.id)) return;
  thumbTried.add(item.id);
  thumbQueue = thumbQueue.then(async () => {
    const form = new FormData();
    form.append('kind', 'thumb');
    form.append('thumb', await makeThumb(img, img.naturalWidth, img.naturalHeight));
    const updated = await api(`/api/items/${item.id}`, { method: 'PUT', body: form });
    if (!item.edit) item.thumb_url = updated.thumb_url;
  }).catch((e) => console.warn(`No thumbnail for ${item.filename}:`, e.message));
}

// ---------- crop and rotate ----------

// `crop` is in fractions (0 to 1) of the image after turning, so it works at any screen size.
const editor = { item: null, img: null, turn: 0, crop: null, shape: 'free', saving: false };
const FULL = { x: 0, y: 0, w: 1, h: 1 };

// The image's size once turned.
function turnedSize() {
  const { naturalWidth: w, naturalHeight: h } = editor.img;
  return editor.turn % 180 ? { w: h, h: w } : { w, h };
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('the image did not load'));
    img.src = url;
  });
}

// Always starts from the original, with your last crop in place, so you can widen it again.
async function openEditor(item) {
  try {
    $('#savedFlag').textContent = 'OPENING';
    const img = await loadImage(item.original_url);
    if (state.selectedId !== item.id || $('#editor').open) return;
    $('#savedFlag').textContent = '';
    Object.assign(editor, {
      item, img, turn: item.edit?.turn || 0, crop: { ...(item.edit?.crop || FULL) }, shape: 'free',
    });
    $('#editor').showModal();
    drawEditor();
  } catch (e) {
    alert(`Could not open the crop tool: ${e.message}`);
  }
}

// Draws part of the turned image onto a canvas. x and y are the top left corner, in image pixels.
function drawTurned(ctx, scale, x, y) {
  const { w, h } = turnedSize();
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(scale, scale);
  ctx.translate(-x, -y);
  if (editor.turn === 90) ctx.translate(w, 0);
  if (editor.turn === 180) ctx.translate(w, h);
  if (editor.turn === 270) ctx.translate(0, h);
  ctx.rotate(editor.turn * Math.PI / 180);
  ctx.drawImage(editor.img, 0, 0);
}

function drawEditor() {
  const stage = $('#editorStage');
  const style = getComputedStyle(stage);
  const roomW = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const roomH = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const size = turnedSize();
  const fit = Math.min(roomW / size.w, roomH / size.h);
  const w = Math.max(1, size.w * fit);
  const h = Math.max(1, size.h * fit);
  $('#editorFrame').style.width = `${w}px`;
  $('#editorFrame').style.height = `${h}px`;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = $('#editorCanvas');
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  drawTurned(canvas.getContext('2d'), canvas.width / size.w, 0, 0);
  drawCrop();
}

function drawCrop() {
  const c = editor.crop;
  for (const node of [$('#editorBox'), $('#editorHole')]) {
    node.style.left = `${c.x * 100}%`;
    node.style.top = `${c.y * 100}%`;
    node.style.width = `${c.w * 100}%`;
    node.style.height = `${c.h * 100}%`;
  }
  for (const b of $('#editorShapes').children) {
    b.setAttribute('aria-pressed', String(b.dataset.shape === editor.shape));
  }
}

// Width divided by height for the chosen shape, or 0 for free.
function shapeRatio() {
  const { w, h } = turnedSize();
  return { free: 0, original: w / h, square: 1, portrait: 4 / 5 }[editor.shape];
}

// Fits the chosen shape as large as it goes inside the image, staying centered on the current crop.
function setShape(shape) {
  editor.shape = shape;
  const ratio = shapeRatio();
  if (ratio) {
    const size = turnedSize();
    const c = editor.crop;
    const r = ratio * size.h / size.w; // the same ratio, in fractions of the image
    const w = Math.min(1, r);
    const h = w / r;
    const clamp = (v, max) => Math.min(Math.max(0, v), max);
    editor.crop = { x: clamp(c.x + c.w / 2 - w / 2, 1 - w), y: clamp(c.y + c.h / 2 - h / 2, 1 - h), w, h };
  }
  drawCrop();
}

$('#editorShapes').addEventListener('click', (e) => {
  if (e.target.dataset.shape) setShape(e.target.dataset.shape);
});

$('#editorRotate').addEventListener('click', () => {
  const c = editor.crop;
  editor.turn = (editor.turn + 90) % 360;
  editor.crop = { x: Math.max(0, 1 - c.y - c.h), y: c.x, w: c.h, h: c.w }; // the crop turns with the image
  if (editor.shape === 'portrait') setShape('portrait');
  drawEditor();
});

$('#editorReset').addEventListener('click', () => {
  Object.assign(editor, { turn: 0, crop: { ...FULL }, shape: 'free' });
  drawEditor();
});

$('#editorCancel').addEventListener('click', () => $('#editor').close());
$('#editor').addEventListener('cancel', (e) => { if (editor.saving) e.preventDefault(); });
$('#editor').addEventListener('close', () => { editor.img = null; });
window.addEventListener('resize', () => { if ($('#editor').open && editor.img) drawEditor(); });

// Drag a corner to resize, or the middle to move.
$('#editorBox').addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || editor.saving) return;
  e.preventDefault();
  const box = $('#editorBox');
  const { width: W, height: H } = $('#editorFrame').getBoundingClientRect();
  const c = editor.crop;
  const start = { x: c.x * W, y: c.y * H, w: c.w * W, h: c.h * H };
  const corner = e.target.dataset.corner?.split(',').map(Number);
  const ratio = shapeRatio();
  box.setPointerCapture(e.pointerId);

  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    const dx = ev.clientX - e.clientX;
    const dy = ev.clientY - e.clientY;
    let { x, y, w, h } = start;
    if (!corner) {
      x = Math.min(Math.max(0, x + dx), W - w);
      y = Math.min(Math.max(0, y + dy), H - h);
    } else {
      const [right, bottom] = corner;
      const maxW = right ? W - x : x + w; // room between the opposite corner and the edge
      const maxH = bottom ? H - y : y + h;
      let nw = Math.min(Math.max(w + (right ? dx : -dx), Math.min(40, maxW)), maxW);
      let nh = Math.min(Math.max(h + (bottom ? dy : -dy), Math.min(40, maxH)), maxH);
      if (ratio) {
        nw = Math.min(Math.max(nw, nh * ratio), maxW, maxH * ratio);
        nh = nw / ratio;
      }
      if (!right) x += w - nw;
      if (!bottom) y += h - nh;
      w = nw;
      h = nh;
    }
    editor.crop = { x: Math.max(0, x / W), y: Math.max(0, y / H), w: Math.min(1, w / W), h: Math.min(1, h / H) };
    drawCrop();
  };
  const stop = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    box.removeEventListener('pointermove', move);
    box.removeEventListener('pointerup', stop);
    box.removeEventListener('pointercancel', stop);
  };
  box.addEventListener('pointermove', move);
  box.addEventListener('pointerup', stop);
  box.addEventListener('pointercancel', stop);
});

// Phones run out of memory on very large canvases, so crops saved there top out at 16 megapixels.
const MAX_PIXELS = phone.matches || navigator.maxTouchPoints > 0 ? 16e6 : 100e6;

async function buildEdit() {
  const { item, turn, crop } = editor;
  const size = turnedSize();
  const x = Math.round(crop.x * size.w);
  const y = Math.round(crop.y * size.h);
  const w = Math.max(1, Math.min(size.w - x, Math.round(crop.w * size.w)));
  const h = Math.max(1, Math.min(size.h - y, Math.round(crop.h * size.h)));
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(w * scale));
  canvas.height = Math.max(1, Math.floor(h * scale));
  drawTurned(canvas.getContext('2d'), scale, x, y);

  // JPEGs stay JPEGs. Everything else can have see-through areas, so it becomes a PNG.
  const file = await toBlob(canvas, item.mime === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.93);
  const form = new FormData();
  form.append('kind', 'edit');
  form.append('file', file);
  form.append('thumb', await makeThumb(canvas, canvas.width, canvas.height));
  form.append('width', canvas.width);
  form.append('height', canvas.height);
  form.append('turn', turn);
  form.append('crop', JSON.stringify(crop));
  return form;
}

$('#editorSave').addEventListener('click', async () => {
  if (editor.saving) return;
  const { item, turn, crop } = editor;
  const untouched = turn === 0 && crop.x < 0.001 && crop.y < 0.001 && crop.w > 0.999 && crop.h > 0.999;
  const buttons = [...document.querySelectorAll('.editor-tools button')];
  editor.saving = true;
  buttons.forEach((b) => { b.disabled = true; });
  $('#editorSave').textContent = 'SAVING';
  try {
    if (!untouched || item.edit) {
      let form;
      if (untouched) {
        form = new FormData();
        form.append('kind', 'reset');
      } else {
        form = await buildEdit();
      }
      Object.assign(item, await api(`/api/items/${item.id}`, { method: 'PUT', body: form }));
      renderGrid();
      renderPanel();
    }
    $('#editor').close();
  } catch (e) {
    alert(`Could not save the crop: ${e.message}`);
  } finally {
    editor.saving = false;
    buttons.forEach((b) => { b.disabled = false; });
    $('#editorSave').textContent = 'SAVE';
  }
});

// ---------- uploads ----------

// Reads an image's size and makes its thumbnail before uploading.
async function readImage(file) {
  try {
    const bmp = await createImageBitmap(file);
    const info = { width: bmp.width, height: bmp.height, thumb: null };
    if (canEdit({ mime: file.type })) info.thumb = await makeThumb(bmp, bmp.width, bmp.height).catch(() => null);
    bmp.close();
    return info;
  } catch {
    return { width: '', height: '', thumb: null };
  }
}

// For 2+ images: ask once for tags, a note and a source that apply to the whole batch.
// Resolves to { tags, note, source }, or null if cancelled.
function askBatchDetails(files, sourceUrl) {
  return new Promise((resolve) => {
    const sheet = $('#batchSheet');
    const thumbs = $('#batchThumbs');
    const urls = [];
    thumbs.replaceChildren();
    for (const file of files.slice(0, 12)) {
      const url = URL.createObjectURL(file);
      urls.push(url);
      thumbs.append(el('img', { src: url, alt: '' }));
    }
    if (files.length > 12) thumbs.append(el('div', { class: 'more', text: `+${files.length - 12}` }));

    $('#batchTitle').textContent = `ADDING ${files.length} IMAGES`;
    $('#batchAdd').textContent = `ADD ${files.length} IMAGES`;
    $('#batchTags').value = state.tag || '';
    $('#batchNote').value = '';
    $('#batchSource').value = sourceUrl;

    sheet.addEventListener('close', () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      if (sheet.returnValue !== 'add') return resolve(null);
      resolve({
        tags: $('#batchTags').value,
        note: $('#batchNote').value.trim(),
        source: $('#batchSource').value.trim(),
      });
    }, { once: true });

    sheet.returnValue = '';
    sheet.showModal();
    // On phones, don't let the keyboard cover the sheet before you've seen it.
    if (phone.matches) document.activeElement?.blur();
    else $('#batchTags').focus();
  });
}

async function uploadFiles(fileList, sourceUrl = '') {
  const files = [...fileList].filter((f) => f.type.startsWith('image/'));
  if (!files.length) return;

  let details = { tags: '', note: '', source: sourceUrl };
  if (files.length > 1) {
    details = await askBatchDetails(files, sourceUrl);
    if (!details) return; // cancelled
  }

  let done = 0;
  let lastId = null;
  const failed = [];
  for (const file of files) {
    const n = done + failed.length + 1;
    setStatus(`UPLOADING ${n}/${files.length}`);
    $('#fab').textContent = `${n}/${files.length}`;
    $('#fab').disabled = true;
    const { width, height, thumb } = await readImage(file);
    const form = new FormData();
    form.append('file', file);
    form.append('width', width);
    form.append('height', height);
    if (thumb) form.append('thumb', thumb);
    if (details.source) form.append('source_url', details.source);
    if (details.tags) form.append('tags', details.tags);
    if (details.note) form.append('note', details.note);
    try {
      const item = await api('/api/items', { method: 'POST', body: form });
      lastId = item.id;
      done++;
    } catch (e) {
      failed.push(`${file.name}: ${e.message}`);
    }
  }
  $('#fab').textContent = '+ ADD';
  $('#fab').disabled = false;
  await refresh();
  // A single image opens straight away so you can tag it.
  if (files.length === 1 && lastId) select(lastId);
  if (failed.length) alert(`Some images did not upload:\n\n${failed.join('\n')}`);
}

$('#uploadBtn').addEventListener('click', () => $('#fileInput').click());
$('#fab').addEventListener('click', () => $('#fileInput').click());
$('#fileInput').addEventListener('change', (e) => {
  uploadFiles(e.target.files);
  e.target.value = '';
});

// Drag and drop anywhere on the page.
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  dragDepth++;
  $('#dropzone').hidden = false;
});
window.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) $('#dropzone').hidden = true;
});
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $('#dropzone').hidden = true;
  // When dragging an image from another site, the browser also hands over its page link.
  const link = e.dataTransfer.getData('text/uri-list').split('\n').find((l) => l.startsWith('http')) || '';
  uploadFiles(e.dataTransfer.files, link);
});

// Paste a screenshot with Cmd+V (skipped while typing in a field).
window.addEventListener('paste', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) {
    e.preventDefault();
    uploadFiles(files);
  }
});

// ---------- start ----------

refresh().catch((e) => setStatus(`ERROR: ${e.message}`.toUpperCase()));
