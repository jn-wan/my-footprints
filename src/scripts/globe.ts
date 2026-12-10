import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { iconSvg } from '../icons';

// Free street map tiles from OpenFreeMap (no key, no limits). Colours are repainted below.
const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const HOME_LAT = 25;
const TYPE_COLORS: Record<string, [string, string]> = {
  Sight: ['#DCE2F3', '#2E3F75'], Restaurant: ['#F9DCC6', '#7A3510'], 'Café': ['#EBDDCB', '#5A3B1E'], Show: ['#EAD6E8', '#5E2A55'],
  Bar: ['#F6D3D3', '#7A2020'], Market: ['#F6E3A6', '#5E4A0F'], Museum: ['#E7EFC8', '#3F4622'], Park: ['#DDEBC9', '#34461C'], Other: ['#E4E0D6', '#3A3A30'],
};

type Place = { id: string; slug: string; name: string; city: string; country: string; cid: string | null; type: string; rating: number; intro: string; lat: number; lon: number; thumb: string };
type Country = { name: string; cid: string; c: string; bbox: number[] };

export function initGlobe() {
  const el = document.getElementById('globe');
  const frame = document.getElementById('globe-frame');
  if (!el || !frame) return;
  const places: Place[] = JSON.parse(document.getElementById('places-data')?.textContent || '[]');
  const countries = new Map<string, Country>();
  const state = { filter: 'All', sel: null as string | null, hi: null as string | null, idleUntil: 0, dragging: false };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Zoom at which the globe *looks* 40% as wide as the box, so it sits inside the drawn stand.
  // The globe is drawn in perspective, so it appears smaller than its map scale suggests; undo that.
  const zoomFor = (lat: number) => {
    const target = 0.4 * el.clientWidth;
    const fov = ((map?.getVerticalFieldOfView?.() ?? 36.87) * Math.PI) / 180;
    const camera = (0.5 * el.clientHeight) / Math.tan(fov / 2);
    const k = target / camera;
    const x = k / Math.sqrt(1 + k * k);
    const radius = (x * camera) / (1 - x);
    return Math.log2((radius * 2 * Math.PI * Math.cos((lat * Math.PI) / 180)) / 512);
  };
  let map: maplibregl.Map;

  map = new maplibregl.Map({
    container: el,
    style: STYLE_URL,
    center: [-10, HOME_LAT],
    zoom: zoomFor(HOME_LAT),
    attributionControl: { compact: true },
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxPitch: 0,
    renderWorldCopies: false,
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();

  const shown = () => places.filter((p) => state.filter === 'All' || p.type === state.filter);
  const toGeo = () => ({
    type: 'FeatureCollection' as const,
    features: shown().map((p) => ({ type: 'Feature' as const, properties: { id: p.id, name: p.name }, geometry: { type: 'Point' as const, coordinates: [p.lon, p.lat] } })),
  });

  // ---------- paint the map in the site's colours ----------
  function repaint() {
    const set = (id: string, prop: string, value: unknown) => { try { map.setPaintProperty(id, prop, value); } catch { /* layer lacks this property */ } };
    for (const layer of map.getStyle().layers) {
      const id = layer.id;
      if (layer.type === 'background') set(id, 'background-color', '#EFE9D2');
      else if (layer.type === 'fill') {
        if (/water|ocean/.test(id)) set(id, 'fill-color', '#8FA4D6');
        else if (/park|wood|grass|forest|landcover|cemetery/.test(id)) { set(id, 'fill-color', '#CBD183'); set(id, 'fill-opacity', 0.55); }
        else if (/building/.test(id)) set(id, 'fill-color', '#E2D7B5');
        else set(id, 'fill-color', '#E8E0C2');
      } else if (layer.type === 'line') {
        if (/water|river/.test(id)) set(id, 'line-color', '#8FA4D6');
        else if (/casing/.test(id)) set(id, 'line-color', '#D9CFAE');
        else if (/boundary|admin/.test(id)) { set(id, 'line-color', '#60693A'); set(id, 'line-opacity', 0.5); }
        else if (/rail/.test(id)) set(id, 'line-color', '#B9AE8C');
        else set(id, 'line-color', '#FFFDF6');
      } else if (layer.type === 'symbol') {
        set(id, 'text-color', /water/.test(id) ? '#3F5187' : '#2E3118');
        set(id, 'text-halo-color', '#F7F3E3');
      } else if (layer.type === 'fill-extrusion') map.removeLayer(id);
    }
  }

  function pinRadius(id: string | null) {
    const hi = ['==', ['get', 'id'], id || ''];
    return ['interpolate', ['linear'], ['zoom'], 1, ['case', hi, 9, 5], 10, ['case', hi, 12, 8]];
  }

  function countryOpacity() {
    const o = state.sel ? ['case', ['==', ['get', 'cid'], state.sel], 0.95, 0.4] : 0.92;
    return ['interpolate', ['linear'], ['zoom'], 0, o, 3, o, 5, 0.12, 8, 0];
  }

  map.on('style.load', async () => {
    map.setProjection({ type: 'globe' });
    try { map.setSky({ 'atmosphere-blend': 0 } as any); } catch { /* older style spec */ }
    repaint();
    const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;

    const geo = await fetch('/countries.geojson').then((r) => r.json());
    for (const f of geo.features) countries.set(f.properties.cid, f.properties);
    map.addSource('countries', { type: 'geojson', data: geo });
    map.addLayer({ id: 'paint-countries', type: 'fill', source: 'countries', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': countryOpacity() as any } }, firstLabel);
    map.addLayer({ id: 'paint-outline', type: 'line', source: 'countries', paint: { 'line-color': '#2E3118', 'line-width': 0.7, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.45, 3.5, 0.45, 5, 0] } }, firstLabel);
    map.addLayer({ id: 'paint-selected', type: 'line', source: 'countries', filter: ['==', ['get', 'cid'], '__none__'], paint: { 'line-color': '#2E3118', 'line-width': 2.4, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 0, 1, 4.5, 1, 6, 0] } }, firstLabel);

    map.addSource('places', { type: 'geojson', data: toGeo(), cluster: true, clusterRadius: 38, clusterMaxZoom: 16 });
    map.addLayer({ id: 'clusters', type: 'circle', source: 'places', filter: ['has', 'point_count'], paint: { 'circle-color': '#C46428', 'circle-radius': 15, 'circle-stroke-color': '#F7F3E3', 'circle-stroke-width': 3 } });
    map.addLayer({ id: 'cluster-count', type: 'symbol', source: 'places', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true }, paint: { 'text-color': '#FFF8EC' } });
    map.addLayer({ id: 'pins', type: 'circle', source: 'places', filter: ['!', ['has', 'point_count']], paint: { 'circle-color': '#C46428', 'circle-radius': pinRadius(null) as any, 'circle-stroke-color': '#F7F3E3', 'circle-stroke-width': 2.5 } });
    map.addLayer({ id: 'pin-labels', type: 'symbol', source: 'places', minzoom: 10, filter: ['!', ['has', 'point_count']], layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 14, 'text-anchor': 'left', 'text-offset': [1.1, 0] }, paint: { 'text-color': '#2E3118', 'text-halo-color': '#F7F3E3', 'text-halo-width': 2 } });
    renderPanel();
  });

  // ---------- keep the globe sitting in its stand ----------
  // MapLibre already keeps the globe the same size while it is dragged, so only the
  // smallest zoom (the "whole globe in the stand" size) is set here, never during a drag.
  const fitStand = () => map.setMinZoom(zoomFor(0));
  const syncMode = () => frame.classList.toggle('flat', map.getZoom() > zoomFor(map.getCenter().lat) + 0.35);
  map.on('move', syncMode);
  map.once('load', fitStand);
  new ResizeObserver(() => {
    map.resize();
    fitStand();
    if (!frame.classList.contains('flat')) map.setZoom(zoomFor(map.getCenter().lat));
    syncMode();
  }).observe(frame);

  // gentle spin while nobody is touching it
  const pause = () => { state.idleUntil = performance.now() + 4000; };
  for (const ev of ['mousedown', 'touchstart', 'wheel', 'dragstart'] as const) map.on(ev, pause);
  const spin = () => {
    if (!reduceMotion && !state.sel && performance.now() > state.idleUntil && !frame.classList.contains('flat') && !map.isMoving() && document.visibilityState === 'visible') {
      const c = map.getCenter();
      map.setCenter([c.lng + 0.04, c.lat]);
    }
    requestAnimationFrame(spin);
  };
  map.once('idle', () => requestAnimationFrame(spin));

  // ---------- clicks ----------
  for (const id of ['clusters', 'pins', 'paint-countries']) {
    map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
  }
  map.on('click', (e) => {
    pause();
    const hits = map.queryRenderedFeatures(e.point, { layers: ['clusters', 'pins'].filter((l) => map.getLayer(l)) });
    const cluster = hits.find((f) => f.layer.id === 'clusters');
    if (cluster) {
      const src = map.getSource('places') as maplibregl.GeoJSONSource;
      src.getClusterExpansionZoom(cluster.properties.cluster_id).then((z) => {
        map.easeTo({ center: (cluster.geometry as any).coordinates, zoom: Math.min(z + 0.5, 18), duration: 900 });
      });
      return;
    }
    const pin = hits.find((f) => f.layer.id === 'pins');
    if (pin) {
      const p = places.find((x) => x.id === pin.properties.id);
      if (!p) return;
      if (p.cid && state.sel !== p.cid) selectCountry(p.cid, { fly: false });
      highlight(p.id);
      map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 13), duration: 900 });
      return;
    }
    if (map.getZoom() > 7 || !map.getLayer('paint-countries')) return;
    const country = map.queryRenderedFeatures(e.point, { layers: ['paint-countries'] })[0];
    if (country) selectCountry(country.properties.cid, { fly: true });
  });

  function selectCountry(cid: string, { fly }: { fly: boolean }) {
    state.sel = cid;
    state.hi = null;
    map.setPaintProperty('paint-countries', 'fill-opacity', countryOpacity() as any);
    map.setFilter('paint-selected', ['==', ['get', 'cid'], cid]);
    renderPanel();
    const c = countries.get(cid);
    if (fly && c) {
      let [w, s, e, n] = c.bbox;
      if (e < w) e += 360;
      map.fitBounds([[w, s], [e, n]], { padding: 48, maxZoom: 9, duration: reduceMotion ? 0 : 1500 });
    }
  }

  function highlight(id: string | null) {
    state.hi = id;
    if (map.getLayer('pins')) map.setPaintProperty('pins', 'circle-radius', pinRadius(id) as any);
    renderPanel();
  }

  function reset() {
    state.sel = null;
    highlight(null);
    if (map.getLayer('paint-countries')) {
      map.setPaintProperty('paint-countries', 'fill-opacity', countryOpacity() as any);
      map.setFilter('paint-selected', ['==', ['get', 'cid'], '__none__']);
    }
    map.flyTo({ center: [map.getCenter().lng, HOME_LAT], zoom: zoomFor(HOME_LAT), duration: reduceMotion ? 0 : 1400 });
    renderPanel();
  }

  document.getElementById('zoom-in')?.addEventListener('click', () => { pause(); map.zoomIn({ duration: 400 }); });
  document.getElementById('zoom-out')?.addEventListener('click', () => { pause(); map.zoomOut({ duration: 400 }); });
  document.getElementById('zoom-reset')?.addEventListener('click', reset);
  document.getElementById('panel-back')?.addEventListener('click', reset);

  // ---------- filters ----------
  document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter || 'All';
      document.querySelectorAll('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      (map.getSource('places') as maplibregl.GeoJSONSource | undefined)?.setData(toGeo());
      highlight(null);
    });
  });

  // ---------- side panel ----------
  function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function renderPanel() {
    const home = document.getElementById('panel-home')!;
    const detail = document.getElementById('panel-country')!;
    home.hidden = !!state.sel;
    detail.hidden = !state.sel;
    const list = shown();

    if (!state.sel) {
      const box = document.getElementById('country-list')!;
      box.replaceChildren();
      const groups = new Map<string, { name: string; count: number }>();
      for (const p of list) {
        const key = p.cid || p.country;
        const g = groups.get(key) || { name: p.country, count: 0 };
        g.count++;
        groups.set(key, g);
      }
      for (const [cid, g] of [...groups].sort((a, b) => b[1].count - a[1].count)) {
        const btn = make('button', 'country-btn');
        btn.type = 'button';
        const left = make('span', 'country-btn-name');
        const dot = make('span', 'dot');
        dot.style.background = countries.get(cid)?.c || '#EFCE7B';
        left.append(dot, make('span', '', g.name));
        btn.append(left, make('span', 'country-btn-count', `${g.count} ${g.count === 1 ? 'place' : 'places'}`));
        btn.addEventListener('click', () => { pause(); if (countries.has(cid)) selectCountry(cid, { fly: true }); });
        box.append(btn);
      }
      document.getElementById('country-empty')!.hidden = groups.size > 0;
      return;
    }

    const c = countries.get(state.sel);
    const inCountry = list.filter((p) => p.cid === state.sel);
    document.getElementById('country-name')!.textContent = c?.name || '';
    document.getElementById('country-count')!.textContent = inCountry.length
      ? `${inCountry.length} ${inCountry.length === 1 ? 'place' : 'places'} in ${new Set(inCountry.map((p) => p.city || 'Elsewhere')).size === 1 ? '1 city' : new Set(inCountry.map((p) => p.city || 'Elsewhere')).size + ' cities'}${state.filter === 'All' ? '' : ' · ' + state.filter}`
      : 'No footprints here yet.';
    const box = document.getElementById('place-list')!;
    box.replaceChildren();
    // group by city, biggest city first
    const byCity = new Map<string, Place[]>();
    for (const p of inCountry) {
      const key = p.city || 'Elsewhere';
      byCity.set(key, [...(byCity.get(key) || []), p]);
    }
    const cities = [...byCity].sort((x, y) => y[1].length - x[1].length);
    for (const [city, group] of cities) {
      const head = make('div', 'city-head');
      head.append(make('h3', 'city-name', city), make('span', 'city-count', `${group.length} ${group.length === 1 ? 'place' : 'places'}`));
      box.append(head);
      for (const p of group) box.append(placeCard(p));
    }
  }

  function placeCard(p: Place) {
    {
      const a = make('a', 'place-card' + (state.hi === p.id ? ' is-hi' : ''));
      a.href = `/places/${p.slug}/`;
      const [bg, fg] = TYPE_COLORS[p.type] || TYPE_COLORS.Other;
      const icon = make('span', 'place-icon');
      icon.style.background = bg;
      icon.style.color = fg;
      icon.title = p.type;
      icon.append(iconSvg(p.type));
      const body = make('div', 'place-card-body');
      body.append(make('div', 'place-card-name', p.name), make('div', 'place-card-meta', p.type));
      if (p.rating) body.append(make('div', 'stars place-card-stars', '★'.repeat(p.rating) + '☆'.repeat(5 - p.rating)));
      if (p.intro) body.append(make('div', 'place-card-intro', p.intro));
      a.append(icon, body);
      a.addEventListener('mouseenter', () => { if (state.hi !== p.id && map.getLayer('pins')) map.setPaintProperty('pins', 'circle-radius', pinRadius(p.id) as any); });
      a.addEventListener('mouseleave', () => { if (map.getLayer('pins')) map.setPaintProperty('pins', 'circle-radius', pinRadius(state.hi) as any); });
      return a;
    }
  }

  renderPanel();
}
