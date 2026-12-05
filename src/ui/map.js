import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { pinsToShow, pinSetKey, canDragPin } from './pins.js';
import { locationSource, statusColor } from '../core/provenance.js';
import { withWriteLock, runWrites } from './run-writes.js';
import { mapZoomFromWheel, snapZoomTarget, PINCH_IDLE_MS } from './zoom-helpers.js';

// Same colours as the gallery's status dots.
const COLORS = { green: '#22a559', blue: '#2563eb', grey: '#9ca3af', red: '#dc2626' };

const dotIcon = (cls, size) => L.divIcon({
  className: '',
  html: `<span class="${cls}"></span>`,
  iconSize: [size, size],
  iconAnchor: [size / 2, size / 2],
});

// Tooltip content as a text node: Leaflet puts string content in via innerHTML, and photo
// file names and place names from the search service are not trusted markup.
const textTooltip = text => {
  const span = document.createElement('span');
  span.textContent = text;
  return span;
};

export function mountMap(el, state) {
  const map = L.map(el, { worldCopyJump: true }).setView([20, 0], 2);
  // Touchpad pinch arrives as ctrl+wheel with tiny deltas; Leaflet's wheel handler would round
  // those away. Zoom proportionally around the cursor the way Leaflet's own touch pinch does
  // (map._move with pinch: true scales the tiles already shown instead of loading new levels,
  // so nothing goes grey), then settle on a whole level once the gesture goes idle.
  // Uses Leaflet 1.9 internals (_moveStart/_move/_animateZoom), as its TouchZoom handler does.
  let pinchTimer = null;
  let pinchPoint = null;
  let pinchZoom = null; // fractional zoom while a gesture has moved the map, else null
  const centerFor = (point, zoom) => {
    const latlng = map.containerPointToLatLng(point);
    const offset = point.subtract(map.getSize().divideBy(2));
    return map.unproject(map.project(latlng, zoom).subtract(offset), zoom);
  };
  // Ends a gesture now: settle on the nearest whole level around the last cursor point.
  function settlePinch() {
    clearTimeout(pinchTimer);
    pinchTimer = null;
    if (pinchZoom === null) return;
    pinchZoom = null;
    const target = snapZoomTarget(map.getZoom(), map.getMinZoom(), map.getMaxZoom());
    const center = centerFor(pinchPoint, target);
    if (map._zoomAnimated) map._animateZoom(center, target, true, false);
    else map._resetView(center, target);
  }
  el.addEventListener('wheel', e => {
    if (!e.ctrlKey) { settlePinch(); return; } // a plain wheel zoom first ends the pinch
    e.preventDefault(); // never let the page zoom
    e.stopImmediatePropagation(); // Leaflet's own wheel handler must not also act
    if (map._animatingZoom) return; // the settle animation runs ~250 ms; resume after it
    pinchPoint = map.mouseEventToContainerPoint(e);
    const from = pinchZoom ?? map.getZoom();
    const z = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), mapZoomFromWheel(from, e.deltaY, e.deltaMode)));
    if (z !== from) {
      if (pinchZoom === null) { map._stop(); map._moveStart(true, false); }
      pinchZoom = z;
      map._move(centerFor(pinchPoint, z), z, { pinch: true, round: false });
    }
    clearTimeout(pinchTimer);
    pinchTimer = setTimeout(settlePinch, PINCH_IDLE_MS);
  }, { capture: true, passive: false });
  // A drag or touch during the idle wait ends the pinch first, so it can't jump afterwards.
  el.addEventListener('pointerdown', settlePinch, { capture: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    referrerPolicy: 'strict-origin-when-cross-origin',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  new ResizeObserver(() => map.invalidateSize()).observe(el);

  const layer = L.layerGroup().addTo(map);

  // Under the +/- buttons: bring the photos' pins back into view after panning away.
  const FitControl = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const bar = L.DomUtil.create('div', 'leaflet-bar');
      const a = L.DomUtil.create('a', 'map-fit-btn', bar);
      a.href = '#';
      a.title = 'Show the photos on the map';
      a.setAttribute('role', 'button');
      a.setAttribute('aria-label', a.title);
      a.appendChild(fitIcon());
      L.DomEvent.disableClickPropagation(bar);
      L.DomEvent.on(a, 'click', e => { L.DomEvent.preventDefault(e); fitPins(pinsToShow(state.get().photos, state.get().selected)); });
      return bar;
    },
  });
  new FitControl().addTo(map);

  // "Fit to pins" icon: four corner brackets around a pin dot (built with DOM, no markup strings).
  function fitIcon() {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '18', height: '18', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    for (const d of ['M4 9V5a1 1 0 0 1 1-1h4', 'M15 4h4a1 1 0 0 1 1 1v4', 'M20 15v4a1 1 0 0 1-1 1h-4', 'M9 20H5a1 1 0 0 1-1-1v-4']) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    }
    const dot = document.createElementNS(NS, 'circle');
    for (const [k, v] of Object.entries({ cx: '12', cy: '12', r: '2.5', fill: 'currentColor', stroke: 'none' })) dot.setAttribute(k, v);
    svg.appendChild(dot);
    return svg;
  }

  function fitPins(pins) {
    if (pins.length === 1) map.setView([pins[0].gps.lat, pins[0].gps.lon], 15);
    else if (pins.length > 1) map.fitBounds(L.latLngBounds(pins.map(p => [p.gps.lat, p.gps.lon])), { maxZoom: 16, padding: [24, 24] });
  }
  let searchMarker = null;
  let lastKey = null;
  let last = {};
  // Where a dropped pin is shown while its write runs ({ path, lat, lon }), so the rebuilds
  // triggered by the write lock don't snap it back to the old photo.gps.
  let pending = null;

  const baseName = p => p.split(/[\\/]/).pop();

  // Selects the pin's photo and asks the gallery to scroll to it (a fresh object each
  // click, so clicking the same pin again re-reveals it after the user scrolled away).
  function selectOnly(path) {
    state.set({ selected: new Set([path]), anchor: path, reveal: { path } });
  }

  // Writes the dropped position through the shared write lock, so it is recorded for undo.
  async function dropPin(photo, marker) {
    const folder = state.get().folder;
    const { lat, lng } = marker.getLatLng().wrap();
    const name = photo.name ?? baseName(photo.path);
    pending = { path: photo.path, lat, lon: lng };
    try {
      await withWriteLock(state, async () => {
        try {
          await runWrites(state, {
            ops: [{ photo, kind: 'write', lat, lon: lng, source: 'manual' }],
            folder,
            progressLabel: () => 'Setting location…',
            stoppedPrefix: 'Could not set location',
            historyLabel: `Move ${name}`,
            summarize: result => (result.failed.length ? `Could not set location: ${result.failed[0].error}` : 'Location set'),
          });
        } finally {
          pending = null; // before the lock's release re-renders the pins
        }
      });
    } finally {
      // photo.gps is only changed once the file is written, so it is the truth either way:
      // the new spot on success, the old one on failure (also when the lock refused to start).
      pending = null;
      render(state.get());
    }
  }

  function render(s) {
    const pins = pinsToShow(s.photos, s.selected);
    const draggable = canDragPin(s.photos, s);
    layer.clearLayers();
    for (const photo of pins) {
      const pos = pending?.path === photo.path ? pending : photo.gps;
      const ll = [pos.lat, pos.lon];
      let marker;
      if (draggable) {
        marker = L.marker(ll, { draggable: true, icon: dotIcon('pin-dot pin-drag', 20) });
        marker.on('dragend', () => dropPin(photo, marker));
      } else {
        const color = COLORS[statusColor(locationSource(photo, s.prov.get(photo)))];
        marker = L.circleMarker(ll, { radius: 7, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 });
      }
      marker.bindTooltip(textTooltip(photo.name ?? baseName(photo.path)));
      marker.on('click', () => selectOnly(photo.path));
      marker.addTo(layer);
    }
    const key = pinSetKey(pins);
    if (key !== lastKey) {
      lastKey = key;
      fitPins(pins);
    }
  }

  state.subscribe(s => {
    // Skip progress/message-only updates.
    const keys = ['photos', 'selected', 'prov', 'busy', 'tagging'];
    if (keys.every(k => last[k] === s[k])) return;
    last = Object.fromEntries(keys.map(k => [k, s[k]]));
    render(s);
  });
  render(state.get());

  function clearSearchResult() {
    if (searchMarker) { map.removeLayer(searchMarker); searchMarker = null; }
  }

  return {
    showSearchResult({ lat, lon, name }) {
      clearSearchResult();
      searchMarker = L.marker([lat, lon], { icon: dotIcon('pin-dot pin-search', 22), keyboard: false }).addTo(map);
      if (name) searchMarker.bindTooltip(textTooltip(String(name)));
      map.setView([lat, lon], Math.max(map.getZoom(), 14));
    },
    clearSearchResult,
  };
}
