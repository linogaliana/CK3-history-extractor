// Hand-drawn SVG line charts (no chart library). Series colours come from the caller;
// all text uses the site's text colours. Built with createElementNS and textContent only.
import './charts.css';
import { h } from './ui.js';

// Validated categorical palette, in the order it must be assigned.
export const CATEGORICAL = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_WIDTH = 640;
const DEFAULT_HEIGHT = 240;
const GRID_COLOUR = '#eaecf0';
const AXIS_TEXT = '#54595d';
const TEXT = '#202122';
const CROSSHAIR = '#a2a9b1';
const END_LABEL_GAP = 14; // minimum vertical distance between two direct end labels, in viewBox units
const LONG_SERIES = 20; // above this many years, the data table shows every 10 years plus the last year

function defaultFormat(v) {
  return Number(v).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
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

/**
 * Line chart of one or more yearly series.
 * series: [{ key, label, color, points: [{ x: year, y: value }] }]
 * Returns a <figure> node. Missing years break the line; the y axis starts at 0 when no value is negative.
 */
export function lineChart({ series, yLabel, format, height } = {}) {
  const fmt = format ?? defaultFormat;
  const chartHeight = height ?? DEFAULT_HEIGHT;
  const list = prepareSeries(series ?? []).filter((s) => s.points.length > 0);
  const figure = h('figure', { class: 'chart' });

  if (list.length === 0) {
    figure.append(h('p', { class: 'muted' }, 'Aucune donnée à afficher.'));
    return figure;
  }

  const years = [...new Set(list.flatMap((s) => s.points.map((p) => p.x)))].sort((a, b) => a - b);
  const xMin = years[0];
  const xMax = years[years.length - 1];
  const xSpan = xMax - xMin || 1;

  const values = list.flatMap((s) => s.points.map((p) => p.y));
  let yMin = Math.min(...values);
  let yMax = Math.max(...values);
  if (yMin >= 0) yMin = 0;
  if (yMin === yMax) yMax = yMin + (Math.abs(yMin) || 1);
  const yTicks = valueTicks(yMin, yMax);
  const yLow = yTicks[0];
  const yHigh = yTicks[yTicks.length - 1];
  const ySpan = yHigh - yLow || 1;

  const showLegend = list.length >= 2;
  const showEndLabels = list.length >= 2 && list.length <= 4;
  const pad = { top: 10, right: showEndLabels ? 130 : 12, bottom: 26, left: 52 };
  const innerWidth = VIEW_WIDTH - pad.left - pad.right;
  const innerHeight = chartHeight - pad.top - pad.bottom;
  const sx = (x) => pad.left + ((x - xMin) / xSpan) * innerWidth;
  const sy = (v) => pad.top + (1 - (v - yLow) / ySpan) * innerHeight;

  if (yLabel) figure.append(h('div', { class: 'chart-ylabel' }, yLabel));
  if (showLegend) {
    figure.append(
      h(
        'ul',
        { class: 'chart-legend' },
        list.map((s) =>
          h(
            'li',
            null,
            h('span', { class: 'chart-swatch', style: `background-color: ${s.color}` }),
            s.label,
          ),
        ),
      ),
    );
  }

  const svg = svgEl('svg', {
    viewBox: `0 0 ${VIEW_WIDTH} ${chartHeight}`,
    class: 'chart-svg',
    role: 'img',
    'aria-label': `Graphique : ${list.map((s) => s.label).join(', ')}`,
  });

  // Recessive grid and axis labels.
  const axes = svgEl('g', { class: 'chart-axes' });
  for (const v of yTicks) {
    const y = sy(v);
    axes.append(
      svgEl('line', {
        x1: pad.left,
        x2: VIEW_WIDTH - pad.right,
        y1: y,
        y2: y,
        stroke: GRID_COLOUR,
        'stroke-width': 1,
      }),
    );
    axes.append(
      svgEl('text', { x: pad.left - 6, y: y + 4, 'text-anchor': 'end', 'font-size': 11, fill: AXIS_TEXT }, fmt(v)),
    );
  }
  for (const year of yearTicks(xMin, xMax)) {
    axes.append(
      svgEl(
        'text',
        { x: sx(year), y: chartHeight - pad.bottom + 16, 'text-anchor': 'middle', 'font-size': 11, fill: AXIS_TEXT },
        String(year),
      ),
    );
  }

  // 2px lines with round joins; a gap in the years breaks the line.
  const lines = svgEl('g', {
    class: 'chart-lines',
    fill: 'none',
    'stroke-width': 2,
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round',
  });
  for (const s of list) {
    for (const seg of segmentsOf(s.points)) {
      const d = seg.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(' ');
      // A lone year is drawn as a dot (round caps on a zero-length segment).
      lines.append(svgEl('path', { d: seg.length === 1 ? `${d} h0.01` : d, stroke: s.color }));
    }
  }

  // Direct labels at the end of each line, nudged apart vertically.
  const endLabels = svgEl('g', { class: 'chart-end-labels' });
  if (showEndLabels) {
    const ends = list
      .map((s) => {
        const last = s.points[s.points.length - 1];
        return { label: s.label, x: sx(last.x), y: sy(last.y) };
      })
      .sort((a, b) => a.y - b.y);
    let previous = -Infinity;
    for (const end of ends) {
      end.y = Math.max(end.y, previous + END_LABEL_GAP);
      previous = end.y;
      endLabels.append(svgEl('text', { x: end.x + 6, y: end.y + 4, 'font-size': 12, fill: TEXT }, end.label));
    }
  }

  // Hover: crosshair, one dot per series, and a tooltip. The overlay captures pointer and touch input.
  const crosshair = svgEl('line', {
    class: 'chart-crosshair',
    y1: pad.top,
    y2: chartHeight - pad.bottom,
    stroke: CROSSHAIR,
    'stroke-width': 1,
    visibility: 'hidden',
  });
  const dots = list.map((s) =>
    svgEl('circle', { r: 4, fill: s.color, stroke: '#fff', 'stroke-width': 1.5, visibility: 'hidden' }),
  );
  const overlay = svgEl('rect', {
    class: 'chart-overlay',
    x: pad.left,
    y: pad.top,
    width: innerWidth,
    height: innerHeight,
    fill: 'transparent',
  });
  svg.append(axes, lines, endLabels, crosshair, ...dots, overlay);

  const tooltip = h('div', { class: 'chart-tooltip', hidden: true });
  const plot = h('div', { class: 'chart-plot' }, svg, tooltip);

  // Raw year under the pointer, in data units.
  const yearAtPointer = (event) => {
    const rect = svg.getBoundingClientRect();
    const viewX = ((event.clientX - rect.left) / rect.width) * VIEW_WIDTH;
    return xMin + ((viewX - pad.left) / innerWidth) * xSpan;
  };

  const nearestYear = (raw) => {
    let best = years[0];
    for (const year of years) {
      if (Math.abs(year - raw) < Math.abs(best - raw)) best = year;
    }
    return best;
  };

  const hide = () => {
    crosshair.setAttribute('visibility', 'hidden');
    dots.forEach((dot) => dot.setAttribute('visibility', 'hidden'));
    tooltip.hidden = true;
  };

  const showYear = (year) => {
    const x = sx(year);
    crosshair.setAttribute('x1', x);
    crosshair.setAttribute('x2', x);
    crosshair.setAttribute('visibility', 'visible');

    const rows = list.map((s, i) => {
      const dot = dots[i];
      if (!s.byYear.has(year)) {
        dot.setAttribute('visibility', 'hidden');
        return { label: s.label, color: s.color, value: null };
      }
      const value = s.byYear.get(year);
      dot.setAttribute('cx', x);
      dot.setAttribute('cy', sy(value));
      dot.setAttribute('visibility', 'visible');
      return { label: s.label, color: s.color, value };
    });
    // Highest value first; series without a value at this year go last.
    rows.sort((a, b) => {
      if (a.value === null || b.value === null) return (a.value === null) - (b.value === null);
      return b.value - a.value;
    });

    tooltip.replaceChildren(
      h('div', { class: 'chart-tooltip-year' }, String(year)),
      rows.map((r) =>
        h(
          'div',
          { class: 'chart-tooltip-row' },
          h('span', { class: 'chart-swatch', style: `background-color: ${r.color}` }),
          h('span', null, `${r.label} : `),
          h('b', null, r.value === null ? '—' : fmt(r.value)),
        ),
      ),
    );
    tooltip.hidden = false;

    // Keep the tooltip inside the plot: right of the crosshair, or left of it near the right edge.
    const anchor = x * (svg.getBoundingClientRect().width / VIEW_WIDTH);
    const tooltipWidth = tooltip.offsetWidth;
    let left = anchor + 12;
    if (left + tooltipWidth > plot.clientWidth) left = anchor - tooltipWidth - 12;
    tooltip.style.left = `${Math.max(0, left)}px`;
  };

  const onPointer = (event) => showYear(nearestYear(yearAtPointer(event)));
  overlay.addEventListener('pointermove', onPointer);
  overlay.addEventListener('pointerdown', onPointer);
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('pointercancel', hide);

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
        h('th', { scope: 'col' }, 'Année'),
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
      h('summary', null, 'Voir les données'),
      h('div', { class: 'table-scroll' }, table),
    ),
  );

  return figure;
}
