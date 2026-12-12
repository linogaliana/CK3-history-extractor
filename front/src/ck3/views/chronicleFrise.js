// Multi-track chronicle timeline (SVG, vanilla JS, no dependencies).
//
// Tracks, from top to bottom:
//   - Souverains: one band per reign, linked to the ruler's page.
//   - Étendue du royaume: step-area chart of the number of counties over time.
//   - Titres majeurs: gains (up, green) and losses (down, red) of major titles.
//   - Guerres: one dot per war, coloured by outcome, stacked when they collide.
//   - Batailles: one vertical tick per battle, green if won, red if lost.
//
// Visible text comes from the per-language dictionary below; code comments are in English.

import './chronicleFrise.css';
import { makeT, fmtNum } from '../../core/i18n.js';

const t = makeT({
  fr: {
    'track.reigns': 'Souverains',
    'track.titles': 'Titres majeurs',
    'track.wars': 'Guerres',
    'track.battles': 'Batailles',
    'realm.labelTop': 'Étendue du',
    'realm.labelBottom': 'royaume',
    'realm.unit': 'comtés',
    'tip.gain': 'Acquisition',
    'tip.loss': 'Perte',
    'tip.title': '{kind} : {name} ({year})',
    'legend.warWon': 'Guerre remportée',
    'legend.warLost': 'Guerre perdue',
    'legend.warUnknown': 'Guerre, issue inconnue',
    'legend.titleGain': 'Acquisition de titre',
    'legend.titleLoss': 'Perte de titre',
    'legend.battleWon': 'Bataille remportée',
    'legend.battleLost': 'Bataille perdue',
    'aria.label': 'Frise chronologique de {from} à {to}',
  },
  en: {
    'track.reigns': 'Rulers',
    'track.titles': 'Major titles',
    'track.wars': 'Wars',
    'track.battles': 'Battles',
    'realm.labelTop': 'Realm',
    'realm.labelBottom': 'size',
    'realm.unit': 'counties',
    'tip.gain': 'Gained',
    'tip.loss': 'Lost',
    'tip.title': '{kind}: {name} ({year})',
    'legend.warWon': 'War won',
    'legend.warLost': 'War lost',
    'legend.warUnknown': 'War, outcome unknown',
    'legend.titleGain': 'Title gained',
    'legend.titleLoss': 'Title lost',
    'legend.battleWon': 'Battle won',
    'legend.battleLost': 'Battle lost',
    'aria.label': 'Chronological timeline from {from} to {to}',
  },
});

const SVG_NS = 'http://www.w3.org/2000/svg';

// Layout constants, in SVG user units (the viewBox is always VIEW_W wide).
const VIEW_W = 1000;
const GUTTER_X = 8;        // x of the track labels (left column)
const PLOT_X0 = 120;       // x of the first year on the axis
const PLOT_X1 = 990;       // x of the last year on the axis
const AXIS_Y = 22;         // y of the year axis line; labels sit above it
const TRACKS_Y = 26;       // y where the first track starts

const BAND_H = 44;
const REALM_H = 80;
const BATTLE_H = 24;
const TITLE_ROW_H = 14;
const WAR_ROW_H = 10;
const MAX_ROWS = 3;        // stacking limit for titles and wars

// Band colours alternate by reign order.
const BAND_COLORS = ['#c8d8ea', '#d6e8c4', '#f0dfb6'];
const WIN_COLOR = '#14866d';
const LOSS_COLOR = '#d33';
const NEUTRAL_COLOR = '#8a8f98';
const REALM_FILL = '#c8d8ea';
const REALM_STROKE = '#36c';

// Rough glyph widths (SVG units) used to decide whether a label fits.
const BAND_CHAR_W = 6.5;   // font-size 12
const SMALL_CHAR_W = 6;    // font-size 11

// Creates an SVG element. Null, undefined and false attributes/children are skipped.
function svgEl(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    el.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

// Creates an HTML element with the same argument conventions as svgEl.
function htmlEl(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    el.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

// Roman numeral for a positive integer (used for reign ordinals).
function toRoman(n) {
  if (!Number.isInteger(n) || n <= 0 || n >= 4000) return String(n);
  const table = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let rest = n;
  let out = '';
  for (const [value, symbol] of table) {
    while (rest >= value) {
      out += symbol;
      rest -= value;
    }
  }
  return out;
}

// Rough width of a text string for a given per-glyph width.
function estimateWidth(text, charWidth) {
  return Array.from(text).length * charWidth;
}

// Track builders. Each returns { label: string[], height, render(y) }, where
// render(y) returns the SVG nodes of the track whose top edge is at y.

function reignsTrack(reigns, ctx) {
  const sorted = [...reigns].sort((a, b) => a.ordinal - b.ordinal);

  const render = (y) =>
    sorted.map((reign, index) => {
      const startYear = ctx.clampYear(Number(reign.startYear));
      const endYear = ctx.clampYear(Number(reign.endYear));
      const x1 = ctx.xOf(startYear);
      const width = Math.max(ctx.xOf(endYear) - x1, 1.5);
      const roman = toRoman(reign.ordinal);
      const full = reign.name ? `${roman} ${reign.name}` : roman;

      // Prefer the full label, fall back to the Roman ordinal, otherwise no text.
      let text = null;
      if (estimateWidth(full, BAND_CHAR_W) + 4 <= width) {
        text = full;
      } else if (estimateWidth(roman, BAND_CHAR_W) + 4 <= width) {
        text = roman;
      }

      const children = [
        svgEl('title', null, `${full} (${reign.startYear} – ${reign.endYear})`),
        svgEl('rect', {
          x: x1,
          y,
          width,
          height: BAND_H,
          fill: BAND_COLORS[index % BAND_COLORS.length],
          stroke: '#ffffff',
          'stroke-width': 1,
        }),
        text
          ? svgEl(
              'text',
              {
                x: x1 + width / 2,
                y: y + BAND_H / 2 + 4,
                'text-anchor': 'middle',
                'font-size': 12,
                class: 'cf-band-label',
              },
              text,
            )
          : null,
      ];

      // Reigns with a page link are anchors; the others are plain groups.
      return reign.href
        ? svgEl('a', { href: reign.href, class: 'cf-band' }, children)
        : svgEl('g', { class: 'cf-band' }, children);
    });

  return { label: [t('track.reigns')], height: BAND_H, render };
}

// realmLabel: track label lines; realmUnit: unit of the counts (peak label and legend).
function realmTrack(realmSize, reigns, ctx, realmLabel, realmUnit) {
  const points = [...realmSize].sort((a, b) => a.year - b.year);
  const top = 10;   // offset of the highest possible value
  const base = 70;  // offset of the zero line
  const maxCounties = Math.max(...points.map((p) => p.counties), 1);

  const render = (y) => {
    const yOf = (counties) => y + base - (counties / maxCounties) * (base - top);

    // Step line: each value holds until the next data point, then jumps.
    const steps = [];
    points.forEach((p, i) => {
      const x = ctx.xOf(p.year);
      if (i > 0) steps.push([x, yOf(points[i - 1].counties)]);
      steps.push([x, yOf(p.counties)]);
    });
    steps.push([PLOT_X1, yOf(points[points.length - 1].counties)]);

    const x0 = steps[0][0];
    const linePath = steps.map(([x, py], i) => `${i === 0 ? 'M' : 'L'}${x},${py}`).join(' ');
    const areaPath = `M${x0},${y + base} ${linePath.replace(/^M/, 'L')} L${PLOT_X1},${y + base} Z`;

    // Label the peak (first occurrence of the maximum).
    const peak = points.find((p) => p.counties === maxCounties);
    const peakX = ctx.xOf(peak.year);
    const peakY = yOf(peak.counties);
    let anchor = 'middle';
    if (peakX < PLOT_X0 + 70) anchor = 'start';
    else if (peakX > PLOT_X1 - 70) anchor = 'end';

    // Dashed separators at reign boundaries, to relate the chart to the bands.
    const boundaries = [...reigns]
      .sort((a, b) => a.ordinal - b.ordinal)
      .slice(1)
      .map((reign) => {
        const x = ctx.xOf(ctx.clampYear(Number(reign.startYear)));
        return svgEl('line', {
          x1: x,
          x2: x,
          y1: y + top,
          y2: y + base,
          class: 'cf-boundary',
          'stroke-dasharray': '2 3',
        });
      });

    return [
      ...boundaries,
      svgEl('path', { d: areaPath, fill: REALM_FILL, stroke: 'none' }),
      svgEl('path', { d: linePath, fill: 'none', stroke: REALM_STROKE, 'stroke-width': 1.5 }),
      svgEl(
        'text',
        {
          x: peakX,
          y: Math.max(peakY - 4, y + 9),
          'text-anchor': anchor,
          'font-size': 11,
          class: 'cf-realm-max',
        },
        `${fmtNum(maxCounties)} ${realmUnit}`,
      ),
    ];
  };

  return { label: realmLabel, height: REALM_H, render };
}

function titlesTrack(titles, ctx) {
  const items = [...titles].sort((a, b) => a.year - b.year);

  // Greedy stacking: each label goes in the first row where it does not overlap
  // the previous label in that row. If every row is taken, the least-used row wins.
  const rowEnd = new Array(MAX_ROWS).fill(-Infinity);
  const placed = items.map((item) => {
    const x = ctx.xOf(item.year);
    const width = estimateWidth(item.name, SMALL_CHAR_W);
    const toLeft = x + 6 + width > PLOT_X1 + 10;
    const left = toLeft ? x - 6 - width : x + 6;
    const right = toLeft ? x - 6 : x + 6 + width;

    // No free row: the marker is drawn without a label (its tooltip still names the title).
    const row = rowEnd.findIndex((end) => left >= end + 3);
    if (row !== -1) rowEnd[row] = right;
    return { item, x, row, toLeft };
  });

  const rows = Math.max(1, ...placed.map((p) => p.row + 1));
  const height = 16 + rows * TITLE_ROW_H;

  const render = (y) =>
    placed.map(({ item, x, row, toLeft }) => {
      const isGain = item.kind === 'gain';
      const color = isGain ? WIN_COLOR : LOSS_COLOR;
      const cy = y + 9;
      // Up-pointing triangle for a gain, down-pointing for a loss.
      const points = isGain
        ? `${x},${cy - 5} ${x - 4},${cy + 3} ${x + 4},${cy + 3}`
        : `${x},${cy + 5} ${x - 4},${cy - 3} ${x + 4},${cy - 3}`;
      const tooltip = t('tip.title', { kind: isGain ? t('tip.gain') : t('tip.loss'), name: item.name, year: item.year });

      return svgEl(
        'a',
        { href: item.href, class: 'cf-title' },
        svgEl('title', null, tooltip),
        svgEl('polygon', { points, fill: color }),
        row === -1
          ? null
          : svgEl(
          'text',
          {
            x: toLeft ? x - 6 : x + 6,
            y: y + 26 + row * TITLE_ROW_H,
            'text-anchor': toLeft ? 'end' : 'start',
            'font-size': 11,
            class: 'cf-title-label',
          },
          item.name,
        ),
      );
    });

  return { label: [t('track.titles')], height, render };
}

function warsTrack(wars, ctx) {
  const items = [...wars].sort((a, b) => a.year - b.year);

  // Greedy stacking: a dot goes in the first row whose last dot is at least
  // MIN_GAP to its left. If every row is taken, the row with the oldest dot is reused.
  const MIN_GAP = 9;
  const lastX = [];
  const placed = items.map((war) => {
    const x = ctx.xOf(war.year);
    let row = -1;
    for (let r = 0; r < MAX_ROWS; r++) {
      if (lastX[r] === undefined || x - lastX[r] >= MIN_GAP) {
        row = r;
        break;
      }
    }
    if (row === -1) row = lastX.indexOf(Math.min(...lastX));
    lastX[row] = x;
    return { war, x, row };
  });

  const rows = Math.max(1, ...placed.map((p) => p.row + 1));
  const height = 10 + rows * WAR_ROW_H;

  const render = (y) =>
    placed.map(({ war, x, row }) => {
      let fill = NEUTRAL_COLOR;
      if (war.outcome === 'win') fill = WIN_COLOR;
      else if (war.outcome === 'loss') fill = LOSS_COLOR;

      const dot = svgEl('circle', {
        cx: x,
        cy: y + 10 + row * WAR_ROW_H,
        r: 4,
        fill,
        stroke: '#ffffff',
        'stroke-width': 0.8,
      });
      const tooltip = svgEl('title', null, war.label);

      // Dots with a page link are anchors; the others are plain groups.
      return war.href
        ? svgEl('a', { href: war.href, class: 'cf-war' }, tooltip, dot)
        : svgEl('g', { class: 'cf-war' }, tooltip, dot);
    });

  return { label: [t('track.wars')], height, render };
}

function battlesTrack(battles, ctx) {
  const render = (y) =>
    battles.map((battle) => {
      const x = ctx.xOf(battle.year);
      return svgEl(
        'g',
        { class: 'cf-battle' },
        svgEl('title', null, battle.label),
        svgEl('line', {
          x1: x,
          x2: x,
          y1: y + 5,
          y2: y + BATTLE_H - 5,
          stroke: battle.won ? WIN_COLOR : LOSS_COLOR,
          'stroke-width': 2.5,
          'stroke-linecap': 'round',
        }),
      );
    });

  return { label: [t('track.battles')], height: BATTLE_H, render };
}

// Legend: only lists the symbols actually used by the data.
function buildLegend(data, realmLabel, realmUnit) {
  const entries = [];
  const wars = data.wars ?? [];
  const titles = data.titles ?? [];
  const battles = data.battles ?? [];

  const icon = (...shapes) =>
    svgEl('svg', { viewBox: '0 0 12 12', class: 'cf-legend-icon', 'aria-hidden': 'true' }, shapes);

  if (wars.some((w) => w.outcome === 'win')) {
    entries.push([t('legend.warWon'), icon(svgEl('circle', { cx: 6, cy: 6, r: 4, fill: WIN_COLOR }))]);
  }
  if (wars.some((w) => w.outcome === 'loss')) {
    entries.push([t('legend.warLost'), icon(svgEl('circle', { cx: 6, cy: 6, r: 4, fill: LOSS_COLOR }))]);
  }
  if (wars.some((w) => w.outcome !== 'win' && w.outcome !== 'loss')) {
    entries.push([t('legend.warUnknown'), icon(svgEl('circle', { cx: 6, cy: 6, r: 4, fill: NEUTRAL_COLOR }))]);
  }
  if (titles.some((t) => t.kind === 'gain')) {
    entries.push([
      t('legend.titleGain'),
      icon(svgEl('polygon', { points: '6,1 11,10 1,10', fill: WIN_COLOR })),
    ]);
  }
  if (titles.some((t) => t.kind === 'loss')) {
    entries.push([
      t('legend.titleLoss'),
      icon(svgEl('polygon', { points: '6,11 11,2 1,2', fill: LOSS_COLOR })),
    ]);
  }
  if ((data.realmSize ?? []).length > 0) {
    entries.push([
      `${realmLabel.join(' ')} (${realmUnit})`,
      icon(svgEl('rect', { x: 1, y: 3, width: 10, height: 8, fill: REALM_FILL, stroke: REALM_STROKE })),
    ]);
  }
  if (battles.some((b) => b.won)) {
    entries.push([
      t('legend.battleWon'),
      icon(svgEl('line', { x1: 6, y1: 1, x2: 6, y2: 11, stroke: WIN_COLOR, 'stroke-width': 2.5 })),
    ]);
  }
  if (battles.some((b) => !b.won)) {
    entries.push([
      t('legend.battleLost'),
      icon(svgEl('line', { x1: 6, y1: 1, x2: 6, y2: 11, stroke: LOSS_COLOR, 'stroke-width': 2.5 })),
    ]);
  }

  return htmlEl(
    'ul',
    { class: 'cf-legend' },
    entries.map(([text, symbol]) => htmlEl('li', null, symbol, htmlEl('span', null, text))),
  );
}

// Builds the whole timeline figure: an SVG with the tracks, and a legend below.
export function frise(data) {
  const firstYear = Number(data.firstYear);
  const lastYear = Number(data.lastYear);
  const span = Math.max(lastYear - firstYear, 1);
  const clampYear = (year) => Math.min(Math.max(year, firstYear), lastYear);
  const xOf = (year) => PLOT_X0 + ((clampYear(year) - firstYear) / span) * (PLOT_X1 - PLOT_X0);
  const ctx = { xOf, clampYear };

  const reigns = data.reigns ?? [];
  const realmSize = data.realmSize ?? [];
  const titles = data.titles ?? [];
  const wars = data.wars ?? [];
  const battles = data.battles ?? [];
  const realmLabel = data.realmLabel ?? [t('realm.labelTop'), t('realm.labelBottom')];
  const realmUnit = data.realmUnit ?? t('realm.unit');

  // Empty tracks are skipped entirely; the reign track is always shown.
  const tracks = [reignsTrack(reigns, ctx)];
  if (realmSize.length > 0) tracks.push(realmTrack(realmSize, reigns, ctx, realmLabel, realmUnit));
  if (titles.length > 0) tracks.push(titlesTrack(titles, ctx));
  if (wars.length > 0) tracks.push(warsTrack(wars, ctx));
  if (battles.length > 0) tracks.push(battlesTrack(battles, ctx));

  // Stack the tracks vertically and remember each track's top edge.
  let cursor = TRACKS_Y;
  const placed = tracks.map((track) => {
    const y = cursor;
    cursor += track.height;
    return { track, y };
  });
  const totalHeight = cursor;

  const parts = [];

  // Year axis: ticks every 25 years, labels every 50 (every 25 for short spans).
  const labelStep = span > 150 ? 50 : 25;
  parts.push(svgEl('line', { x1: PLOT_X0, x2: PLOT_X1, y1: AXIS_Y, y2: AXIS_Y, class: 'cf-axis' }));
  for (let year = Math.ceil(firstYear / 25) * 25; year <= lastYear; year += 25) {
    const x = xOf(year);
    parts.push(svgEl('line', { x1: x, x2: x, y1: AXIS_Y - 4, y2: AXIS_Y, class: 'cf-axis' }));
    if (year % labelStep === 0) {
      parts.push(
        svgEl('text', { x, y: AXIS_Y - 7, 'text-anchor': 'middle', 'font-size': 11, class: 'cf-axis-label' }, year),
      );
    }
  }

  // Track separators, track labels, then the track contents.
  placed.forEach(({ track, y }, index) => {
    if (index > 0) {
      parts.push(svgEl('line', { x1: 0, x2: VIEW_W, y1: y, y2: y, class: 'cf-separator' }));
    }
    const centre = y + track.height / 2;
    track.label.forEach((line, i) => {
      parts.push(
        svgEl(
          'text',
          {
            x: GUTTER_X,
            y: centre - ((track.label.length - 1) * 6) + i * 12 + 4,
            'font-size': 11,
            class: 'cf-track-label',
          },
          line,
        ),
      );
    });
    parts.push(track.render(y));
  });

  // Light gridlines drawn over the tracks, without intercepting pointer events.
  for (let year = Math.ceil(firstYear / 25) * 25; year <= lastYear; year += 25) {
    const x = xOf(year);
    parts.push(
      svgEl('line', {
        x1: x,
        x2: x,
        y1: AXIS_Y,
        y2: totalHeight,
        class: 'cf-grid',
        'pointer-events': 'none',
      }),
    );
  }

  const svg = svgEl(
    'svg',
    {
      viewBox: `0 0 ${VIEW_W} ${totalHeight}`,
      class: 'cf-svg',
      role: 'group',
      'aria-label': t('aria.label', { from: firstYear, to: lastYear }),
    },
    parts,
  );

  return htmlEl('figure', { class: 'cf-frise' }, svg, buildLegend(data, realmLabel, realmUnit));
}
