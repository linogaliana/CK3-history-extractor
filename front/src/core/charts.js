// Hand-drawn SVG line charts (no chart library), in the manner of Observable Plot: every series is drawn
// faintly, the part of each line up to the pointer's year is highlighted, and the values at that year are
// labelled next to a vertical rule. Built with createElementNS and textContent only; no data reaches innerHTML.
import './charts.css';
import { h } from './ui.js';
import { locale, makeT } from './i18n.js';

const t = makeT({
  fr: {
    noData: 'Aucune donnée à afficher.',
    chartAria: ({ names }) => `Graphique : ${names}`,
    year: 'Année',
    showData: 'Voir les données',
  },
  en: {
    noData: 'No data to display.',
    chartAria: ({ names }) => `Chart: ${names}`,
    year: 'Year',
    showData: 'View the data',
  },
});

// Validated categorical palette, in the order it must be assigned.
export const CATEGORICAL = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_WIDTH = 640;
const DEFAULT_HEIGHT = 240;
const PAD = { top: 22, right: 12, bottom: 26, left: 52 }; // top leaves room for the pointer's year
const GRID_COLOUR = '#eaecf0';
const BASELINE_COLOUR = '#c8ccd1';
const AXIS_TEXT = '#54595d';
const TEXT = '#202122';
const RULE_COLOUR = '#a2a9b1';
const BASE_OPACITY = 0.25;
const LABEL_GAP = 14; // minimum vertical distance between two value labels, in viewBox units
const LABEL_OFFSET = 6; // horizontal distance between the rule and a value label
const LONG_SERIES = 20; // above this many years, the data table shows every 10 years plus the last year

function defaultFormat(v) {
  return Number(v).toLocaleString(locale(), { maximumFractionDigits: 2 });
}

function svgEl(name, attrs, text) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    node.setAttribute(key, String(value));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

// Keeps finite points only, sorted by year, with a year -> value lookup.
function prepareSeries(list) {
  return list.map((s) => {
    const points = (s.points ?? [])
      .map((p) => ({ x: Number(p.x), y: p.y === null || p.y === undefined ? NaN : Number(p.y) }))
      .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      .sort((a, b) => a.x - b.x);
    return { ...s, points, byYear: new Map(points.map((p) => [p.x, p.y])) };
  });
}

// Splits points where a year is missing, so that gaps show as breaks in the line.
function segmentsOf(points) {
  const segments = [];
  let current = [];
  for (const p of points) {
    if (current.length > 0 && p.x - current[current.length - 1].x > 1) {
      segments.push(current);
      current = [];
    }
    current.push(p);
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

// SVG path data through points that carry pixel coordinates (px, py). A lone point becomes a dot.
function pathOf(pts) {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M${pts[0].px.toFixed(1)} ${pts[0].py.toFixed(1)} h0.01`;
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.px.toFixed(1)} ${p.py.toFixed(1)}`).join(' ');
}

// A step of 1, 2 or 5 times a power of ten giving about `count` intervals over `range` (range > 0).
function niceStep(range, count) {
  const raw = range / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / magnitude;
  const factor = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return factor * magnitude;
}

// Whole-year ticks, about six of them, inside [min, max].
function yearTicks(min, max) {
  if (min === max) return [min];
  const step = Math.max(1, Math.round(niceStep(max - min, 5)));
  const ticks = [];
  for (let year = Math.ceil(min / step) * step; year <= max; year += step) {
    ticks.push(year);
  }
  return ticks;
}

// Value ticks covering [min, max] with nice steps; the first and last ticks are the axis bounds.
function valueTicks(min, max) {
  const step = niceStep(max - min, 5);
  const low = Math.floor(min / step) * step;
  const high = Math.ceil(max / step) * step;
  const count = Math.round((high - low) / step);
  const ticks = [];
  for (let i = 0; i <= count; i += 1) {
    ticks.push(Number((low + i * step).toPrecision(12)));
  }
  return ticks;
}

// Vertical centres for value labels, given their anchor y values in ascending order. Each label is pushed
// down until it is LABEL_GAP below the previous one; if the last one falls below `hi`, the list is pushed
// back up from the bottom. Labels stay between `lo` and `hi` whenever there is room for them.
function spreadLabels(ys, lo, hi) {
  const out = [...ys];
  let previous = lo - LABEL_GAP;
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Math.max(out[i], previous + LABEL_GAP);
    previous = out[i];
  }
  if (out.length > 0 && out[out.length - 1] > hi) {
    out[out.length - 1] = hi;
    for (let i = out.length - 2; i >= 0; i -= 1) {
      out[i] = Math.min(out[i], out[i + 1] - LABEL_GAP);
    }
  }
  return out;
}

/**
 * Line chart of one or more yearly series.
 * series: [{ key, label, color, points: [{ x: year, y: value }] }]
 * Returns a <figure> node. Missing years break the line; the y axis starts at 0 when no value is negative.
 * Hovering or touching the plot moves a vertical rule to the nearest year; the lines are highlighted up to it.
 */
export function lineChart({ series, yLabel, format, height } = {}) {
  const fmt = format ?? defaultFormat;
  const chartHeight = height ?? DEFAULT_HEIGHT;
  const list = prepareSeries(series ?? []).filter((s) => s.points.length > 0);
  const figure = h('figure', { class: 'chart' });

  if (list.length === 0) {
    figure.append(h('p', { class: 'muted' }, t('noData')));
    return figure;
  }

  const years = [...new Set(list.flatMap((s) => s.points.map((p) => p.x)))].sort((a, b) => a - b);
  const xMin = years[0];
  const xMax = years[years.length - 1];
  const xSpan = xMax - xMin || 1;

  const values = list.flatMap((s) => s.points.map((p) => p.y));
  let yMin = Math.min(...values);
  let yMax = Math.max(...values);
  if (yMin >= 0) {
    yMin = 0;
  } else {
    const margin = (yMax - yMin) * 0.05;
    yMin -= margin;
    yMax += margin;
  }
  if (yMin === yMax) yMax = yMin + (Math.abs(yMin) || 1);
  const yTicks = valueTicks(yMin, yMax);
  const yLow = yTicks[0];
  const yHigh = yTicks[yTicks.length - 1];
  const ySpan = yHigh - yLow || 1;

  const innerWidth = VIEW_WIDTH - PAD.left - PAD.right;
  const innerHeight = chartHeight - PAD.top - PAD.bottom;
  const plotTop = PAD.top;
  const plotBottom = PAD.top + innerHeight;
  const plotRight = VIEW_WIDTH - PAD.right;
  const sx = (x) => PAD.left + ((x - xMin) / xSpan) * innerWidth;
  const sy = (v) => PAD.top + (1 - (v - yLow) / ySpan) * innerHeight;

  if (yLabel) figure.append(h('div', { class: 'chart-ylabel' }, yLabel));
  if (list.length >= 2) {
    figure.append(
      h(
        'ul',
        { class: 'chart-legend' },
        list.map((s) => {
          const bullet = h('span', { class: 'chart-legend-bullet' }, '●');
          bullet.style.color = s.color;
          return h('li', null, bullet, h('span', { class: 'chart-legend-label' }, s.label));
        }),
      ),
    );
  }

  const svg = svgEl('svg', {
    viewBox: `0 0 ${VIEW_WIDTH} ${chartHeight}`,
    class: 'chart-svg',
    role: 'img',
    'aria-label': t('chartAria', { names: list.map((s) => s.label).join(', ') }),
  });

  // Recessive grid, y and year tick labels, and a light baseline at the bottom of the plot.
  const axes = svgEl('g', { class: 'chart-axes' });
  for (const v of yTicks) {
    const y = sy(v);
    axes.append(
      svgEl('line', { x1: PAD.left, x2: plotRight, y1: y, y2: y, stroke: GRID_COLOUR, 'stroke-width': 1 }),
      svgEl('text', { x: PAD.left - 6, y: y + 4, 'text-anchor': 'end', 'font-size': 11, fill: AXIS_TEXT }, fmt(v)),
    );
  }
  axes.append(
    svgEl('line', {
      x1: PAD.left,
      x2: plotRight,
      y1: plotBottom,
      y2: plotBottom,
      stroke: BASELINE_COLOUR,
      'stroke-width': 1,
    }),
  );
  for (const year of yearTicks(xMin, xMax)) {
    axes.append(
      svgEl(
        'text',
        { x: sx(year), y: chartHeight - PAD.bottom + 16, 'text-anchor': 'middle', 'font-size': 11, fill: AXIS_TEXT },
        String(year),
      ),
    );
  }

  // Base layer: every series in full, thin and faint. A gap in the years breaks the line.
  const base = svgEl('g', { class: 'chart-base', fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  // Highlight layer: from each series' first point up to the pointer's year, thick and opaque.
  const highlight = svgEl('g', {
    class: 'chart-highlight',
    fill: 'none',
    'stroke-width': 3,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  });
  const tracks = [];
  for (const s of list) {
    for (const seg of segmentsOf(s.points)) {
      const pts = seg.map((p) => ({ x: p.x, px: sx(p.x), py: sy(p.y) }));
      base.append(svgEl('path', { d: pathOf(pts), stroke: s.color, 'stroke-width': 1, opacity: BASE_OPACITY }));
      const el = svgEl('path', { stroke: s.color, opacity: 1 });
      highlight.append(el);
      tracks.push({ pts, el });
    }
  }
  // Marker at each series' first point, shown once the pointer year has reached it.
  const starts = list.map((s) => {
    const first = s.points[0];
    const el = svgEl('circle', { cx: sx(first.x), cy: sy(first.y), r: 3, fill: s.color });
    highlight.append(el);
    return { x: first.x, el };
  });

  // Pointer layer: vertical rule, year caret and year text above the plot.
  const pointer = svgEl('g', { class: 'chart-pointer', visibility: 'hidden' });
  const rule = svgEl('line', { y1: plotTop, y2: plotBottom, stroke: RULE_COLOUR, 'stroke-width': 1 });
  const caret = svgEl('polygon', { fill: '#000' });
  const yearText = svgEl('text', { 'text-anchor': 'middle', 'font-size': 12, fill: TEXT });
  pointer.append(rule, caret, yearText);
  const labels = svgEl('g', { class: 'chart-labels' });

  // Transparent plot-area rectangle on top: it receives the pointer and touch input.
  const overlay = svgEl('rect', {
    class: 'chart-overlay',
    x: PAD.left,
    y: plotTop,
    width: innerWidth,
    height: innerHeight,
    fill: 'transparent',
  });
  svg.append(axes, base, highlight, pointer, labels, overlay);

  // Pointer year: null at rest, when the last year of the data is treated as the pointer year for the lines.
  let pointerYear = null;

  // Labels for every series with a value at `year`: a dot on the exact point, and the text beside the rule.
  const drawLabels = (year) => {
    const entries = list
      .filter((s) => s.byYear.has(year))
      .map((s) => {
        const value = s.byYear.get(year);
        return { s, value, x: sx(year), y: sy(value) };
      })
      .sort((a, b) => a.y - b.y);
    const centres = spreadLabels(
      entries.map((e) => e.y),
      plotTop + 8,
      plotBottom - 8,
    );

    const texts = [];
    const nodes = [];
    entries.forEach((e, i) => {
      nodes.push(
        svgEl('circle', { cx: e.x, cy: e.y, r: 4, fill: e.s.color, stroke: '#fff', 'stroke-width': 1.5 }),
      );
      const text = svgEl(
        'text',
        {
          x: e.x + LABEL_OFFSET,
          y: centres[i] + 4,
          'text-anchor': 'start',
          'font-size': 12,
          'font-weight': 'bold',
          fill: e.s.color,
          stroke: '#fff',
          'stroke-width': 3,
          'paint-order': 'stroke',
          'stroke-linejoin': 'round',
        },
        list.length === 1 ? fmt(e.value) : `${e.s.label} | ${fmt(e.value)}`,
      );
      nodes.push(text);
      texts.push({ text, x: e.x });
    });
    labels.replaceChildren(...nodes);

    // Flip the labels to the left of the rule when they would overflow the right edge.
    for (const { text, x } of texts) {
      // Before the svg is laid out (first render) the measured length is 0: estimate it from the text.
      const width = text.getComputedTextLength() || text.textContent.length * 7;
      if (x + LABEL_OFFSET + width > plotRight) {
        text.setAttribute('text-anchor', 'end');
        text.setAttribute('x', x - LABEL_OFFSET);
      }
    }
  };

  // At rest the pointer sits on the last year: lines fully highlighted, rule and values of the last year shown.
  const render = () => {
    const year = pointerYear ?? years[years.length - 1];
    for (const t of tracks) {
      t.el.setAttribute('d', pathOf(t.pts.filter((p) => p.x <= year)));
    }
    for (const st of starts) st.el.setAttribute('visibility', st.x <= year ? 'visible' : 'hidden');
    const x = sx(year);
    rule.setAttribute('x1', x);
    rule.setAttribute('x2', x);
    caret.setAttribute('points', `${x - 5},${plotTop - 6} ${x + 5},${plotTop - 6} ${x},${plotTop}`);
    yearText.setAttribute('x', x);
    yearText.setAttribute('y', plotTop - 9);
    yearText.textContent = String(year);
    pointer.setAttribute('visibility', 'visible');
    drawLabels(year);
  };

  const setPointerYear = (year) => {
    if (year === pointerYear) return;
    pointerYear = year;
    render();
  };

  // Nearest year (of the data) to a raw year, in data units.
  const nearestYear = (raw) => {
    let best = years[0];
    for (const year of years) {
      if (Math.abs(year - raw) < Math.abs(best - raw)) best = year;
    }
    return best;
  };

  // Year under the pointer. Uses the screen matrix so that the scaled (responsive) svg still maps correctly.
  const yearAtPointer = (event) => {
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const local = point.matrixTransform(ctm.inverse());
    const raw = xMin + ((local.x - PAD.left) / innerWidth) * xSpan;
    return nearestYear(Math.min(xMax, Math.max(xMin, raw)));
  };

  const onPointer = (event) => setPointerYear(yearAtPointer(event));
  overlay.addEventListener('pointermove', onPointer);
  overlay.addEventListener('pointerdown', onPointer);
  svg.addEventListener('pointerleave', () => setPointerYear(null));
  svg.addEventListener('pointercancel', () => setPointerYear(null));

  render();

  const plot = h('div', { class: 'chart-plot' }, svg);
  figure.append(plot);

  // Same numbers as a table, hidden until opened.
  const tableYears = years.length > LONG_SERIES ? years.filter((y) => y % 10 === 0 || y === xMax) : years;
  const table = h(
    'table',
    { class: 'wikitable chart-table' },
    h(
      'thead',
      null,
      h(
        'tr',
        null,
        h('th', { scope: 'col' }, t('year')),
        list.map((s) => h('th', { scope: 'col' }, s.label)),
      ),
    ),
    h(
      'tbody',
      null,
      tableYears.map((year) =>
        h(
          'tr',
          null,
          h('th', { scope: 'row' }, String(year)),
          list.map((s) => h('td', null, s.byYear.has(year) ? fmt(s.byYear.get(year)) : '—')),
        ),
      ),
    ),
  );
  figure.append(
    h(
      'details',
      { class: 'chart-data' },
      h('summary', null, t('showData')),
      h('div', { class: 'table-scroll' }, table),
    ),
  );

  return figure;
}
