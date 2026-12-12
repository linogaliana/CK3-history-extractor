// Drawn medallions identifying the game(s) that feed a page. Built with DOM APIs only (no innerHTML).
import { GAME_INFO } from './games.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgNode(tag, attrs, children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    el.setAttribute(key, String(value));
  }
  for (const child of children ?? []) el.appendChild(child);
  return el;
}

// Gold simple crown on a dark red disc.
function drawCk3() {
  return [
    svgNode('polygon', { points: '5,16 4,7 9,11 12,5 15,11 20,7 19,16', fill: '#d4af37' }),
    svgNode('rect', { x: 5, y: 16, width: 14, height: 2, fill: '#d4af37' }),
  ];
}

// White simple caravel on a dark blue disc: hull, mast and two sails.
function drawEu4() {
  return [
    svgNode('path', { d: 'M5 15 H19 L16.5 19 H7.5 Z', fill: '#ffffff' }),
    svgNode('line', { x1: 12, y1: 5, x2: 12, y2: 15, stroke: '#ffffff', 'stroke-width': 1 }),
    svgNode('path', { d: 'M12 6 L17 14 L12 14 Z', fill: '#ffffff' }),
    svgNode('path', { d: 'M12 8 L7.5 14 L12 14 Z', fill: '#ffffff' }),
  ];
}

const MEDALLIONS = {
  ck3: { disc: '#8b1a1a', draw: drawCk3 },
  eu4: { disc: '#1f4e8c', draw: drawEu4 },
};

function medallion(key) {
  const spec = MEDALLIONS[key];
  const label = GAME_INFO[key].label;
  const svg = svgNode(
    'svg',
    {
      class: `game-badge game-badge-${key}`,
      width: 22,
      height: 22,
      viewBox: '0 0 24 24',
      role: 'img',
      'aria-label': label,
    },
    [],
  );
  const title = document.createElementNS(SVG_NS, 'title');
  title.textContent = label;
  svg.appendChild(title);
  svg.appendChild(svgNode('circle', { cx: 12, cy: 12, r: 11.5, fill: spec.disc }));
  for (const node of spec.draw()) svg.appendChild(node);
  return svg;
}

// One medallion per game key (unknown keys are skipped). Empty span for [].
export function gameBadges(keys) {
  const span = document.createElement('span');
  span.className = 'game-badges';
  for (const key of keys ?? []) {
    if (MEDALLIONS[key] && GAME_INFO[key]) span.appendChild(medallion(key));
  }
  return span;
}
