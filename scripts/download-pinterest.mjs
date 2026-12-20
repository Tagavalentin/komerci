#!/usr/bin/env node
// Télécharge des images depuis Pinterest via l'API v5.
//
// Usage :
//   node scripts/download-pinterest.mjs --token <TOKEN> --board "https://www.pinterest.com/<user>/<board>/" [--out server/uploads] [--limit 20]
//   node scripts/download-pinterest.mjs --token <TOKEN> --pins "https://pinterest.com/pin/123/,https://pinterest.com/pin/456/" [--out server/uploads]
//
// Scopes requis : boards:read, pins:read

import fs from 'fs';
import path from 'path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]]);
    return acc;
  }, [])
);

const TOKEN = args.token || process.env.PINTEREST_TOKEN;
const OUT = args.out || 'server/uploads';
const LIMIT = parseInt(args.limit || '20', 10);

if (!TOKEN) {
  console.error('Token manquant : --token <TOKEN> ou env PINTEREST_TOKEN');
  process.exit(1);
}
if (!args.board && !args.pins) {
  console.error('Préciser --board <url> ou --pins <urls séparées par des virgules>');
  process.exit(1);
}

const API = 'https://api.pinterest.com/v5';

async function apiGet(p) {
  const res = await fetch(`${API}${p}`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Pinterest API ${res.status} sur ${p} : ${text.slice(0, 300)}`);
  }
  return res.json();
}

function parseBoardUrl(url) {
  // https://www.pinterest.com/<user>/<board>/ ou /<user>/<board>/<pinId>/
  const m = url.match(/pinterest\.com\/([^/]+)\/([^/?#]+)/);
  if (!m) throw new Error(`URL board invalide : ${url}`);
  return { username: m[1], board: m[2] };
}

function parsePinId(url) {
  const m = url.match(/pin\/(\d+)/);
  return m?.[1];
}

async function listBoardPins(boardUrl) {
  const { username, board } = parseBoardUrl(boardUrl);
  const pins = [];
  let bookmark;
  do {
    const q = `?page_size=100${bookmark ? `&bookmark=${encodeURIComponent(bookmark)}` : ''}`;
    const data = await apiGet(`/boards/${username}/${board}/pins${q}`);
    pins.push(...(data.items || []));
    bookmark = data.bookmark;
    if (pins.length >= LIMIT) break;
  } while (bookmark);
  return pins.slice(0, LIMIT);
}

async function getPin(pinId) {
  return apiGet(`/pins/${pinId}`);
}

function pickImageUrl(pin) {
  const imgs = pin.images || {};
  // images : { "600x": {...}, "originals": {...}, "1200x": {...} }
  return imgs['1200x']?.url || imgs.originals?.url || imgs['600x']?.url || null;
}

function slugify(s) {
  return (s || 'pin').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'pin';
}

async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download ${res.status} : ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(file, buf);
  return buf.length;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  let pins = [];
  if (args.board) {
    console.log(`Board : ${args.board}`);
    pins = await listBoardPins(args.board);
  } else {
    const ids = String(args.pins).split(',').map((s) => s.trim()).filter(Boolean).map(parsePinId).filter(Boolean);
    for (const id of ids.slice(0, LIMIT)) pins.push(await getPin(id));
  }

  console.log(`${pins.length} pin(s) trouvés.`);

  const manifest = [];
  for (const [i, pin] of pins.entries()) {
    const imgUrl = pickImageUrl(pin);
    if (!imgUrl) { console.log(`- pin ${pin.id} : pas d'image`); continue; }
    const ext = (imgUrl.split('?')[0].match(/\.(jpe?g|png|webp|gif)$/i)?.[1] || 'jpg').toLowerCase();
    const file = path.join(OUT, `${String(i + 1).padStart(3, '0')}-${slugify(pin.title || pin.id)}.${ext}`);
    try {
      const size = await download(imgUrl, file);
      manifest.push({ pin_id: pin.id, title: pin.title, url: pin.link || null, image: file, bytes: size });
      console.log(`✓ ${file} (${(size / 1024).toFixed(0)} Ko) — ${pin.title || pin.id}`);
    } catch (e) {
      console.error(`✗ pin ${pin.id} : ${e.message}`);
    }
  }

  fs.writeFileSync(path.join(OUT, 'pinterest-manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\nTerminé : ${manifest.length} image(s) dans ${OUT}/ (+ pinterest-manifest.json)`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
