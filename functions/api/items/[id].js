// /api/items/:id
// GET    -> one item
// PATCH  -> update { filename?, note?, source_url?, tags?: [names] }
// PUT    -> image changes, sent as a form with a `kind`:
//           thumb: { thumb }                                  add a missing thumbnail
//           edit:  { file, thumb, width, height, turn, crop }  save a crop/rotate
//           reset: {}                                         go back to the original
// DELETE -> remove the item and its images

import {
  shapeItem, ITEM_SELECT, cleanTag, cleanFilename, json, fail, DROP_ORPHAN_TAGS,
  EXT, storeImage, readEdit,
} from '../../../lib/db.js';

async function getItem(env, id) {
  return env.DB.prepare(`${ITEM_SELECT} WHERE i.id = ?`).bind(id).first();
}

export async function onRequestGet({ env, params }) {
  const row = await getItem(env, params.id);
  return row ? json(shapeItem(row)) : fail('Not found', 404);
}

export async function onRequestPatch({ request, env, params }) {
  const id = params.id;
  if (!(await getItem(env, id))) return fail('Not found', 404);

  let body;
  try { body = await request.json(); } catch { return fail('Bad JSON'); }

  const stmts = [];

  if (typeof body.filename === 'string') {
    stmts.push(env.DB.prepare('UPDATE items SET filename = ? WHERE id = ?')
      .bind(cleanFilename(body.filename), id));
  }
  if (typeof body.note === 'string') {
    stmts.push(env.DB.prepare('UPDATE items SET note = ? WHERE id = ?')
      .bind(body.note.slice(0, 5000), id));
  }
  if (typeof body.source_url === 'string') {
    stmts.push(env.DB.prepare('UPDATE items SET source_url = ? WHERE id = ?')
      .bind(body.source_url.trim().slice(0, 2000), id));
  }

  if (Array.isArray(body.tags)) {
    const tags = [...new Set(body.tags.map(cleanTag).filter(Boolean))].slice(0, 60);
    stmts.push(env.DB.prepare('DELETE FROM item_tags WHERE item_id = ?').bind(id));
    for (const name of tags) {
      stmts.push(env.DB.prepare('INSERT OR IGNORE INTO tags (name) VALUES (?)').bind(name));
      stmts.push(env.DB.prepare(
        `INSERT OR IGNORE INTO item_tags (item_id, tag_id, origin)
         SELECT ?, id, 'manual' FROM tags WHERE name = ?`
      ).bind(id, name));
    }
    stmts.push(env.DB.prepare(DROP_ORPHAN_TAGS));
  }

  if (stmts.length) await env.DB.batch(stmts);
  return json(shapeItem(await getItem(env, id)));
}

const isImage = (f) => f && typeof f !== 'string' && EXT[f.type] && f.size <= 50 * 1024 * 1024;

function cleanCrop(raw) {
  try {
    const c = JSON.parse(raw);
    const crop = { x: +c.x, y: +c.y, w: +c.w, h: +c.h };
    const ok = Object.values(crop).every((n) => n >= 0 && n <= 1) && crop.w > 0 && crop.h > 0;
    return ok ? crop : null;
  } catch { return null; }
}

export async function onRequestPut({ request, env, params }) {
  const id = params.id;
  const row = await getItem(env, id);
  if (!row) return fail('Not found', 404);

  const form = await request.formData();
  const kind = form.get('kind');
  const old = readEdit(row);

  if (kind === 'thumb') {
    if (!isImage(form.get('thumb'))) return fail('No thumbnail sent');
    if (!row.thumb_key) {
      const key = await storeImage(env, form.get('thumb'));
      await env.DB.prepare('UPDATE items SET thumb_key = ? WHERE id = ?').bind(key, id).run();
    }
  } else if (kind === 'edit') {
    const width = parseInt(form.get('width'), 10);
    const height = parseInt(form.get('height'), 10);
    const turn = Number(form.get('turn'));
    const crop = cleanCrop(form.get('crop'));
    if (!isImage(form.get('file')) || !isImage(form.get('thumb'))) return fail('No image sent');
    if (!width || !height || !crop || ![0, 90, 180, 270].includes(turn)) return fail('Bad crop');
    const key = await storeImage(env, form.get('file'));
    const thumb = await storeImage(env, form.get('thumb'));
    await env.DB.prepare('UPDATE items SET edit = ? WHERE id = ?')
      .bind(JSON.stringify({ key, thumb, width, height, turn, crop }), id).run();
  } else if (kind === 'reset') {
    await env.DB.prepare('UPDATE items SET edit = NULL WHERE id = ?').bind(id).run();
  } else {
    return fail('Unknown change');
  }

  // Clear out the previous crop's files once the new state is saved.
  if (old && kind !== 'thumb') await env.BUCKET.delete([old.key, old.thumb]);
  return json(shapeItem(await getItem(env, id)));
}

export async function onRequestDelete({ env, params }) {
  const row = await getItem(env, params.id);
  if (!row) return fail('Not found', 404);

  const edit = readEdit(row);
  await env.BUCKET.delete([row.file_key, row.thumb_key, edit?.key, edit?.thumb].filter(Boolean));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM item_tags WHERE item_id = ?').bind(row.id),
    env.DB.prepare('DELETE FROM items WHERE id = ?').bind(row.id),
    env.DB.prepare(DROP_ORPHAN_TAGS),
  ]);
  return json({ ok: true });
}
