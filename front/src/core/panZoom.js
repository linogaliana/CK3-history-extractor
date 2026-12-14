// Pannable, zoomable canvas over a full-resolution source image, with optional sync between several canvases.
// Same interaction as the locator maps (ck3/locator.js), copied here so that core does not depend on a game module:
// drag to pan, Ctrl/Meta + wheel or double-click to zoom, buttons for zoom in, zoom out and the initial view.

import './panZoom.css';
import { h } from './ui.js';
import { makeT } from './i18n.js';

const t = makeT({
  fr: {
    zoomIn: 'Zoom avant',
    zoomOut: 'Zoom arrière',
    reset: 'Vue initiale',
    hint: 'Ctrl + molette pour zoomer',
  },
  en: {
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    reset: 'Reset view',
    hint: 'Ctrl + scroll to zoom',
  },
});

const DEFAULT_WIDTH = 280;
const ZOOM_STEP = 1.5;
const DBLCLICK_ZOOM = 2;
// The closest zoom shows a view this many times smaller than the initial view.
const MAX_ZOOM_IN = 8;
const HINT_MS = 1200;
// Device pixel ratio cap for the canvas backing store.
const MAX_DPR = 2;

const clamp01 = (v) => Math.min(1, Math.max(0, v));

// Group of canvases whose views are shared. Pass the same group to every canvas that must move together.
export function createSyncGroup() {
  return { members: [] };
}

// Canvas showing the view `initial` (source pixels, default: the whole source) of `source`, an offscreen canvas.
// Returns the wrapper element (div.pz-map) holding the canvas, its controls and the wheel hint.
// opts: { initial: {x, y, w, h}, width (CSS pixels), alt, sync (group from createSyncGroup, or null),
//         onHover (called with { x, y } in source pixels as the pointer moves, or null when it leaves or a drag starts) }.
// Every change of view is passed to the other members of `sync`, which repaint without passing it on.
// wrap.setSource(canvas) draws another offscreen canvas of the same size in place of the current one.
export function panZoomCanvas(source, opts = {}) {
  const { width = DEFAULT_WIDTH, alt = '', sync = null, onHover = null } = opts;
  const initial = { ...(opts.initial ?? { x: 0, y: 0, w: source.width, h: source.height }) };
  // The source can be swapped (setSource); the view and the sizes above stay valid for a canvas of the same size.
  const aspect = initial.w / initial.h;
  // Whole source at most, and the view height must fit too.
  const maxW = Math.min(source.width, source.height * aspect);
  const minW = Math.min(initial.w / MAX_ZOOM_IN, maxW);

  const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const canvas = h('canvas', { class: 'pz-canvas', role: 'img', 'aria-label': alt });
  canvas.width = pixelWidth;
  canvas.height = Math.max(1, Math.round(pixelWidth / aspect));
  canvas.style.width = `${width}px`;
  const ctx = canvas.getContext('2d');

  let view = { ...initial };
  let frame = 0;
  let drag = null;
  let hintTimer = 0;
  let hoverFrame = 0;
  let hoverPoint = null;

  // Keeps the view inside the source, at the fixed aspect and within the zoom limits.
  function clampView(v) {
    v.w = Math.min(maxW, Math.max(minW, v.w));
    v.h = v.w / aspect;
    v.x = Math.min(source.width - v.w, Math.max(0, v.x));
    v.y = Math.min(source.height - v.h, Math.max(0, v.y));
  }

  // Draws the view. Past native resolution (view smaller than the canvas), no smoothing keeps provinces crisp.
  function paint() {
    frame = 0;
    ctx.imageSmoothingEnabled = !(view.w < canvas.width);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, view.x, view.y, view.w, view.h, 0, 0, canvas.width, canvas.height);
  }

  // Hover: at most one call per animation frame, with the last pending point. A null point is sent at once.
  function sendHover() {
    hoverFrame = 0;
    if (onHover) onHover(hoverPoint);
  }
  function hover(point) {
    if (!onHover) return;
    if (point) {
      hoverPoint = point;
      if (!hoverFrame) hoverFrame = requestAnimationFrame(sendHover);
      return;
    }
    cancelAnimationFrame(hoverFrame);
    hoverFrame = 0;
    hoverPoint = null;
    onHover(null);
  }

  // At most one repaint per animation frame.
  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint);
  }

  // Linked canvases: this one can be given another view, which it shows without passing it on.
  const member = {
    setView(v) {
      view = { ...v };
      clampView(view);
      schedule();
    },
  };
  if (sync) sync.members.push(member);

  // Passes the view the user just set on to the other canvases of the group.
  function changed() {
    if (!sync) return;
    for (const m of sync.members) {
      if (m !== member) m.setView(view);
    }
  }

  // Pointer position over the canvas, as fractions of its displayed size.
  function fractionOf(e) {
    const r = canvas.getBoundingClientRect();
    const cssW = canvas.clientWidth || width;
    const cssH = canvas.clientHeight || width / aspect;
    return {
      fx: clamp01((e.clientX - r.left - canvas.clientLeft) / cssW),
      fy: clamp01((e.clientY - r.top - canvas.clientTop) / cssH),
    };
  }

  // Zooms by `factor` (above 1 zooms in), keeping the source point under (fx, fy) in place.
  function zoomAt(fx, fy, factor) {
    const rx = view.x + fx * view.w;
    const ry = view.y + fy * view.h;
    const w = Math.min(maxW, Math.max(minW, view.w / factor));
    const nh = w / aspect;
    view = { x: rx - fx * w, y: ry - fy * nh, w, h: nh };
    clampView(view);
    schedule();
    changed();
  }

  const wrap = h('div', { class: 'pz-map' }, canvas);

  // Replaces the drawn source (same size as the current one) and repaints.
  wrap.setSource = (next) => {
    source = next;
    schedule();
  };

  const hint = h('div', { class: 'pz-hint', role: 'status' }, t('hint'));
  function showHint() {
    hint.classList.add('is-visible');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.remove('is-visible'), HINT_MS);
  }

  // Drag to pan. A press without a move changes nothing.
  wrap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.pz-controls')) return;
    hover(null);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, view: { ...view } };
    wrap.setPointerCapture(e.pointerId);
    wrap.classList.add('is-dragging');
  });
  wrap.addEventListener('pointermove', (e) => {
    if (!drag) {
      if (onHover && !e.target.closest('.pz-controls')) {
        const { fx, fy } = fractionOf(e);
        hover({
          x: Math.min(source.width - 1, Math.floor(view.x + fx * view.w)),
          y: Math.min(source.height - 1, Math.floor(view.y + fy * view.h)),
        });
      }
      return;
    }
    if (e.pointerId !== drag.id) return;
    const cssW = canvas.clientWidth || width;
    const cssH = canvas.clientHeight || width / aspect;
    view = { ...drag.view };
    view.x -= ((e.clientX - drag.x) * drag.view.w) / cssW;
    view.y -= ((e.clientY - drag.y) * drag.view.h) / cssH;
    clampView(view);
    schedule();
    changed();
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    if (wrap.hasPointerCapture(e.pointerId)) wrap.releasePointerCapture(e.pointerId);
    wrap.classList.remove('is-dragging');
  };
  wrap.addEventListener('pointerup', endDrag);
  wrap.addEventListener('pointercancel', endDrag);
  wrap.addEventListener('pointerleave', () => hover(null));

  // Wheel: zooms around the pointer with Ctrl or Meta held. Without it, the page scrolls and a hint shows.
  wrap.addEventListener(
    'wheel',
    (e) => {
      if (e.deltaY === 0 || e.target.closest('.pz-controls')) return;
      if (!(e.ctrlKey || e.metaKey)) {
        showHint();
        return;
      }
      e.preventDefault();
      const { fx, fy } = fractionOf(e);
      zoomAt(fx, fy, e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    },
    { passive: false },
  );

  wrap.addEventListener('dblclick', (e) => {
    if (e.target.closest('.pz-controls')) return;
    const { fx, fy } = fractionOf(e);
    zoomAt(fx, fy, DBLCLICK_ZOOM);
  });

  const button = (label, aria, onClick) =>
    h('button', { type: 'button', class: 'pz-btn', 'aria-label': aria, title: aria, onclick: onClick }, label);
  const controls = h(
    'div',
    { class: 'pz-controls' },
    button('+', t('zoomIn'), () => zoomAt(0.5, 0.5, ZOOM_STEP)),
    button('−', t('zoomOut'), () => zoomAt(0.5, 0.5, 1 / ZOOM_STEP)),
    button('⟲', t('reset'), () => {
      view = { ...initial };
      schedule();
      changed();
    }),
  );
  wrap.append(controls, hint);

  paint();
  return wrap;
}
