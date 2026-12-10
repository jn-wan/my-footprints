// Reads the "我的足跡地圖" Notion database and writes everything the site needs:
//   src/data/places.json      – the public places, ready for the pages
//   public/photos/*.webp      – resized copies of every photo (Notion's own photo links expire)
//   public/countries.geojson  – painted country shapes for the globe
// With no NOTION_TOKEN set, it uses scripts/sample-places.json instead, so the site still builds.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import heicConvert from 'heic-convert';
import { feature } from 'topojson-client';
import { geoContains, geoBounds, geoArea } from 'd3-geo';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = (await import('node:module')).createRequire(import.meta.url);

const TOKEN = process.env.NOTION_TOKEN;
const DATABASE_ID = process.env.NOTION_DATABASE_ID || 'c1e10d11f3084258a09217c78068e625';
const ABOUT_PAGE_ID = process.env.NOTION_ABOUT_PAGE_ID || '43266df8b9d581d1b379ec27f8ce25c6';
const NOTION_VERSION = '2025-09-03';
const PHOTO_DIR = path.join(root, 'public', 'photos');

const TYPE_EN = { '景點': 'Sight', '餐廳': 'Restaurant', '咖啡廳': 'Café', 'Show': 'Show', '酒吧': 'Bar', '市集': 'Market', '博物館': 'Museum', '公園': 'Park', '其他': 'Other' };
const PALETTE = ['#C46428', '#60693A', '#EFCE7B', '#E1903E', '#F8CABA', '#CBD183', '#B28622', '#D17089', '#849E15', '#D3C2CD'];

// ---------- Notion API ----------
async function notion(method, url, body) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch('https://api.notion.com/v1/' + url, {
      method,
      headers: { Authorization: `Bearer ${TOKEN}`, 'Notion-Version': NOTION_VERSION, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get('retry-after') || 2) * 1000;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    const json = await res.json();
    if (!res.ok) {
      throw new Error(`Notion ${res.status}: ${json.message || 'error'}\n→ 如果是 object_not_found：請確認「我的足跡地圖」已經在 ⋯ → Connections 加入 My Footprints Website。`);
    }
    return json;
  }
  throw new Error('Notion kept asking us to slow down. Try the build again in a minute.');
}

async function queryAll(dataSourceId) {
  const rows = [];
  let cursor;
  do {
    const res = await notion('POST', `data_sources/${dataSourceId}/query`, {
      filter: { property: '公開', checkbox: { equals: true } },
      page_size: 100,
      start_cursor: cursor,
    });
    rows.push(...res.results);
    cursor = res.has_more ? res.next_cursor : undefined;
  } while (cursor);
  return rows;
}

async function childrenAll(blockId) {
  const out = [];
  let cursor;
  do {
    const q = new URLSearchParams({ page_size: '100' });
    if (cursor) q.set('start_cursor', cursor);
    const res = await notion('GET', `blocks/${blockId}/children?${q}`);
    out.push(...res.results);
    cursor = res.has_more ? res.next_cursor : undefined;
  } while (cursor);
  return out;
}

// ---------- property helpers ----------
const text = (p) => (p?.title || p?.rich_text || []).map((t) => t.plain_text).join('').trim();
const sel = (p) => p?.select?.name || '';
const num = (p) => (typeof p?.number === 'number' ? p.number : null);

// ---------- photos ----------
async function savePhoto(url, base) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    let buf = Buffer.from(await res.arrayBuffer());
    // iPhone photos (HEIC) can't be read by sharp directly, so turn them into JPEG first.
    const brand = buf.subarray(4, 12).toString('latin1');
    if (/^ftyp(heic|heix|hevc|hevx|mif1|msf1)/.test(brand)) {
      buf = Buffer.from(await heicConvert({ buffer: buf, format: 'JPEG', quality: 0.92 }));
    }
    const img = sharp(buf).rotate();
    const big = await img.clone().resize({ width: 1800, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
    await fs.writeFile(path.join(PHOTO_DIR, base + '.webp'), big.data);
    await img.clone().resize({ width: 800, withoutEnlargement: true }).webp({ quality: 78 }).toFile(path.join(PHOTO_DIR, base + '-sm.webp'));
    return { src: `/photos/${base}.webp`, thumb: `/photos/${base}-sm.webp`, w: big.info.width, h: big.info.height };
  } catch (err) {
    console.warn(`  ! skipped a photo (${base}): ${err.message}`);
    return null;
  }
}

const fileUrl = (f) => (f.type === 'external' ? f.external?.url : f.file?.url);

// ---------- page body → simple, escaped HTML ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function rich(rt = []) {
  return rt.map((t) => {
    let s = esc(t.plain_text).replace(/\n/g, '<br>');
    const a = t.annotations || {};
    if (a.code) s = `<code>${s}</code>`;
    if (a.bold) s = `<strong>${s}</strong>`;
    if (a.italic) s = `<em>${s}</em>`;
    if (a.strikethrough) s = `<s>${s}</s>`;
    if (t.href && /^https?:\/\//.test(t.href)) s = `<a href="${esc(t.href)}" target="_blank" rel="noopener">${s}</a>`;
    return s;
  }).join('');
}
async function blocksToHtml(blocks, pageKey) {
  let html = '', list = null, n = 0;
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const b of blocks) {
    const v = b[b.type] || {};
    if (b.type === 'bulleted_list_item' || b.type === 'numbered_list_item') {
      const tag = b.type === 'bulleted_list_item' ? 'ul' : 'ol';
      if (list !== tag) { close(); html += `<${tag}>`; list = tag; }
      html += `<li>${rich(v.rich_text)}</li>`;
      continue;
    }
    close();
    if (b.type === 'paragraph') html += v.rich_text?.length ? `<p>${rich(v.rich_text)}</p>` : '';
    else if (b.type === 'heading_1' || b.type === 'heading_2') html += `<h2>${rich(v.rich_text)}</h2>`;
    else if (b.type === 'heading_3') html += `<h3>${rich(v.rich_text)}</h3>`;
    else if (b.type === 'quote' || b.type === 'callout') html += `<blockquote>${rich(v.rich_text)}</blockquote>`;
    else if (b.type === 'divider') html += '<hr>';
    else if (b.type === 'image') {
      const url = fileUrl(v);
      const p = url && (await savePhoto(url, `${pageKey}-body-${n++}`));
      if (p) html += `<figure><img src="${p.src}" width="${p.w}" height="${p.h}" loading="lazy" alt="">${v.caption?.length ? `<figcaption>${rich(v.caption)}</figcaption>` : ''}</figure>`;
    }
  }
  close();
  return html;
}

// ---------- countries ----------
async function loadCountries() {
  const world50 = JSON.parse(await fs.readFile(require.resolve('world-atlas/countries-50m.json'), 'utf8'));
  const world110 = JSON.parse(await fs.readFile(require.resolve('world-atlas/countries-110m.json'), 'utf8'));
  return {
    detailed: feature(world50, world50.objects.countries).features,
    simple: feature(world110, world110.objects.countries).features,
  };
}
function colorFor(id, name) {
  if (id === '010') return '#E6E1EA';
  let h = 7;
  for (const ch of String(id || name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
// Bounds of the main landmass (so France doesn't include French Guiana, etc.)
function mainBounds(f) {
  if (f.geometry.type !== 'MultiPolygon') return geoBounds(f);
  const polys = f.geometry.coordinates.map((c) => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: c } }));
  polys.sort((a, b) => geoArea(b) - geoArea(a));
  const main = geoBounds(polys[0]);
  const near = polys.filter((p) => {
    const [[x0, y0], [x1, y1]] = geoBounds(p);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, mx = (main[0][0] + main[1][0]) / 2, my = (main[0][1] + main[1][1]) / 2;
    return Math.abs(cx - mx) < 20 && Math.abs(cy - my) < 20;
  });
  return geoBounds({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: near.map((p) => p.geometry.coordinates) } });
}

// Find coordinates from the address (or name + city) when latitude/longitude are empty.
// Uses OpenStreetMap's free Nominatim service, politely: one request per second, with a clear user agent.
let lastLookup = 0;
async function lookup(query) {
  if (!query) return null;
  const wait = lastLookup + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastLookup = Date.now();
  try {
    const res = await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q: query, format: 'jsonv2', limit: '1' }), {
      headers: { 'User-Agent': 'my-footprints-site/1.0 (personal travel map; https://github.com/jn-wan/my-footprints)', 'Accept-Language': 'en' },
    });
    if (!res.ok) return null;
    const [hit] = await res.json();
    return hit ? { lat: Number(hit.lat), lon: Number(hit.lon) } : null;
  } catch {
    return null;
  }
}

// The map draws shapes on a flat grid, so rings that cross the 180° line (Russia, Fiji)
// or wrap around a pole (Antarctica) need fixing, or they smear a band around the globe.
function fixRing(ring) {
  const jumps = [];
  for (let i = 1; i < ring.length; i++) if (Math.abs(ring[i][0] - ring[i - 1][0]) > 180) jumps.push(i);
  if (!jumps.length) return ring;
  if (jumps.length % 2 === 1) {
    // goes around a pole: close it along the pole
    const pole = ring.reduce((t, p) => t + p[1], 0) / ring.length < 0 ? -90 : 90;
    const out = [];
    for (let i = 0; i < ring.length; i++) {
      if (jumps.includes(i)) {
        const a = ring[i - 1], b = ring[i];
        const ea = a[0] > 0 ? 180 : -180, eb = -ea;
        out.push([ea, a[1]], [ea, pole], [eb, pole], [eb, b[1]]);
      }
      out.push(ring[i]);
    }
    return out;
  }
  // crosses the 180° line: keep longitudes continuous instead of jumping
  let shift = 0;
  return ring.map((p, i) => {
    if (i > 0) {
      const d = p[0] - ring[i - 1][0];
      if (d > 180) shift -= 360;
      else if (d < -180) shift += 360;
    }
    return [p[0] + shift, p[1]];
  });
}
function fixGeometry(g) {
  if (g.type === 'Polygon') return { type: 'Polygon', coordinates: g.coordinates.map(fixRing) };
  return { type: 'MultiPolygon', coordinates: g.coordinates.map((poly) => poly.map(fixRing)) };
}

// Read coordinates out of a Google Maps link (short share links are followed to the full address).
function coordsInUrl(u) {
  const t = decodeURIComponent(decodeURIComponent(u));
  const m = t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || t.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || t.match(/[?&](?:q|query|ll|center|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  return m ? { lat: Number(m[1]), lon: Number(m[2]) } : null;
}
function placeNameInUrl(u) {
  const m = decodeURIComponent(u).match(/\/maps\/place\/([^/@?]+)/);
  return m ? m[1].replace(/\+/g, ' ') : '';
}
async function coordsFromMapsLink(link) {
  if (!link) return { coords: null, name: '' };
  let url = link, name = '';
  for (let hop = 0; hop < 8; hop++) {
    const found = coordsInUrl(url);
    name = name || placeNameInUrl(url);
    if (found) return { coords: found, name };
    try {
      const res = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (my-footprints site builder)' } });
      const next = res.headers.get('location');
      if (!next) {
        // some pages put the full link in the HTML instead of redirecting
        const html = res.status < 400 ? await res.text() : '';
        const inPage = html.match(/https:\/\/www\.google\.[a-z.]+\/maps\/[^"'\s<>]+/);
        if (inPage && inPage[0] !== url) { url = inPage[0].replace(/&amp;/g, '&'); continue; }
        break;
      }
      url = new URL(next, url).href;
    } catch {
      break;
    }
  }
  return { coords: coordsInUrl(url), name: name || placeNameInUrl(url) };
}

function slugify(s) {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

// ---------- main ----------
async function main() {
  await fs.mkdir(PHOTO_DIR, { recursive: true });
  await fs.mkdir(path.join(root, 'src', 'data'), { recursive: true });
  const countries = await loadCountries();

  let places;
  if (!TOKEN) {
    console.log('No NOTION_TOKEN — building with sample places.');
    places = JSON.parse(await fs.readFile(path.join(root, 'scripts', 'sample-places.json'), 'utf8'));
  } else {
    console.log('Reading Notion…');
    const db = await notion('GET', `databases/${DATABASE_ID}`);
    const dsId = process.env.NOTION_DATA_SOURCE_ID || db.data_sources?.[0]?.id;
    if (!dsId) throw new Error('Could not find the data source inside the Notion database.');
    const rows = await queryAll(dsId);
    console.log(`  ${rows.length} public place(s)`);
    places = [];
    for (const row of rows) {
      const p = row.properties;
      const key = row.id.replace(/-/g, '').slice(0, 12);
      const name = text(p['名稱']);
      if (!name) continue;
      const photos = [];
      let i = 0;
      for (const f of p['照片']?.files || []) {
        const url = fileUrl(f);
        const saved = url && (await savePhoto(url, `${key}-${i++}`));
        if (saved) photos.push(saved);
      }
      const typeZh = sel(p['類型']) || '其他';
      places.push({
        id: row.id,
        name,
        city: text(p['城市']),
        countryTyped: text(p['國家']),
        type: TYPE_EN[typeZh] || typeZh,
        rating: (sel(p['評分']).match(/⭐/g) || []).length,
        tags: (p['標籤']?.multi_select || []).map((t) => t.name),
        date: p['日期']?.date?.start || '',
        intro: text(p['簡介']),
        address: text(p['地址']),
        mapsUrl: p['Google Maps 連結']?.url || '',
        lat: num(p['緯度']),
        lon: num(p['經度']),
        photos,
        html: await blocksToHtml(await childrenAll(row.id), key),
      });
      const added = places[places.length - 1];
      if (added.lat == null || added.lon == null) {
        // 1) the Google Maps link, 2) the address, 3) the place name + city
        const fromLink = await coordsFromMapsLink(added.mapsUrl);
        const where = [added.city, added.countryTyped].filter(Boolean).join(', ');
        const found = fromLink.coords
          || (added.address && (await lookup(added.address)))
          || (fromLink.name && (await lookup([fromLink.name, where].filter(Boolean).join(', '))))
          || (await lookup([added.name, where].filter(Boolean).join(', ')));
        if (found) { added.lat = found.lat; added.lon = found.lon; console.log(`  located "${added.name}"${fromLink.coords ? ' from its Google Maps link' : ''}`); }
        else console.warn(`  ! could not find where "${added.name}" is, so it won't appear on the globe. Check its Google Maps link.`);
      }
    }
  }

  // About section, from the "About me" Notion page
  const about = { html: '', photo: null };
  if (TOKEN) {
    try {
      const blocks = await childrenAll(ABOUT_PAGE_ID);
      const firstImage = blocks.find((b) => b.type === 'image');
      if (firstImage) about.photo = await savePhoto(fileUrl(firstImage.image), 'about');
      about.html = await blocksToHtml(blocks.filter((b) => b !== firstImage), 'about');
    } catch (err) {
      console.warn('  ! could not read the "About me" page — is My Footprints Website added to it under ⋯ → Connections?');
    }
  }
  await fs.writeFile(path.join(root, 'src', 'data', 'about.json'), JSON.stringify(about));

  // country for each place, from its coordinates
  const used = new Set();
  for (const pl of places) {
    const f = pl.lat != null && pl.lon != null && countries.detailed.find((c) => geoContains(c, [pl.lon, pl.lat]));
    pl.country = f ? f.properties.name : pl.countryTyped || 'Somewhere';
    pl.countryId = f ? f.id : null;
    let slug = slugify(pl.name) || pl.id.replace(/-/g, '').slice(0, 8);
    while (used.has(slug)) slug += '-' + pl.id.replace(/-/g, '').slice(-4);
    used.add(slug);
    pl.slug = slug;
    if (!pl.photos) pl.photos = [];
  }
  places.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  // painted countries for the globe
  const visited = new Set(places.map((p) => p.countryId).filter(Boolean));
  const geo = {
    type: 'FeatureCollection',
    features: countries.simple.map((f) => ({
      type: 'Feature',
      id: Number(f.id) || undefined,
      properties: { name: f.properties.name, cid: f.id || f.properties.name, c: colorFor(f.id, f.properties.name), v: visited.has(f.id) ? 1 : 0, bbox: mainBounds(f).flat().map((n) => Math.round(n * 100) / 100) },
      geometry: fixGeometry(f.geometry),
    })),
  };
  await fs.writeFile(path.join(root, 'public', 'countries.geojson'), JSON.stringify(geo));
  await fs.writeFile(path.join(root, 'src', 'data', 'places.json'), JSON.stringify({ sample: !TOKEN, updated: new Date().toISOString(), places }, null, 1));
  console.log(`Done: ${places.length} place(s), ${visited.size} countr${visited.size === 1 ? 'y' : 'ies'}.`);
}

main().catch((err) => { console.error(err.message || err); process.exit(1); });
