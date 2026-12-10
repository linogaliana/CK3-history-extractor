import './avatar.css';
import { h, ckYear } from './ui.js';

// Stylised bust portraits. The game renders the real portraits in 3D and they are not in the save,
// so the colours of skin, hair and eyes are read from the character's DNA (see tools/export_portrait_palettes.py).

const VIEW_W = 100;
const VIEW_H = 120;
const PARCHMENT = '#efe6d0';
const FRAME = '#3b3024';
const VEIL = '#cbc3b0';
const GREY_HAIR = '#bdbdbd';
const DEFAULT_CLOTHING = '#7b2a35';
const NEUTRAL = { skin: '#d9b38c', hair: '#4a3426', eye: '#4b3a2a' };
const PALETTE_FILES = { hair: 'hair_palette.png', skin: 'skin_palette.png', eye: 'eye_palette.png' };
const HEX_RE = /^#?([0-9a-f]{6})$/i;

// Hair cap shapes (top of the head). The long one is used for women, the short one for men.
const CAP_SHORT = 'M 29 46 Q 26 22 50 21 Q 74 22 71 46 Q 66 34 50 34 Q 34 34 29 46 Z';
const CAP_LONG = 'M 28 52 Q 25 20 50 19 Q 75 20 72 52 Q 66 34 50 33 Q 34 34 28 52 Z';
// Back of the hair (or of the veil), behind the neck and the torso.
const BACK = 'M 27 52 Q 24 20 50 19 Q 76 20 73 52 L 76 90 Q 50 98 24 90 Z';

let palettesPromise = null;
let seq = 0;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function validHex(value) {
  const m = HEX_RE.exec(String(value ?? '').trim());
  return m ? `#${m[1].toLowerCase()}` : null;
}

function rgbOf(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hexOf(rgb) {
  return `#${rgb.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
}

// Linear blend of two "#rrggbb" colours (t = 0 gives a, t = 1 gives b).
function mixHex(a, b, t) {
  const A = rgbOf(a);
  const B = rgbOf(b);
  return hexOf(A.map((v, i) => v + (B[i] - v) * t));
}

// One palette image as RGBA pixels, or null when it cannot be read.
function loadPalette(file) {
  const url = `${import.meta.env.BASE_URL}portraits/${file}`;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        resolve({ width: canvas.width, height: canvas.height, data });
      } catch (err) {
        console.warn('Palette de portraits illisible :', url, err?.message ?? err);
        resolve(null);
      }
    };
    img.onerror = () => {
      console.warn('Palette de portraits absente :', url);
      resolve(null);
    };
    img.src = url;
  });
}

// Loads the three palettes once; each entry is null when its image is missing.
function loadPalettes() {
  if (!palettesPromise) {
    palettesPromise = Promise.all(
      Object.entries(PALETTE_FILES).map(async ([name, file]) => [name, await loadPalette(file)]),
    ).then((entries) => Object.fromEntries(entries));
  }
  return palettesPromise;
}

// The three gene pairs (dominant x, dominant y) of the DNA: hair bytes 0-1, skin 4-5, eyes 8-9. Null when invalid.
function genesOf(dna) {
  try {
    const bin = atob(String(dna ?? '').trim());
    if (bin.length < 12) return null;
    const at = (i) => bin.charCodeAt(i);
    return { hair: [at(0), at(1)], skin: [at(4), at(5)], eye: [at(8), at(9)] };
  } catch {
    return null;
  }
}

// Colour of one gene read from its palette, or null when it cannot be read.
function sampleGene(palette, pair) {
  if (!palette || !pair) return null;
  const x = Math.round((pair[0] / 255) * (palette.width - 1));
  const y = Math.round((pair[1] / 255) * (palette.height - 1));
  const k = (y * palette.width + x) * 4;
  return hexOf([palette.data[k], palette.data[k + 1], palette.data[k + 2]]);
}

function coloursOf(dna, palettes) {
  const genes = genesOf(dna);
  const pick = (name) => (genes ? sampleGene(palettes[name], genes[name]) : null) ?? NEUTRAL[name];
  return { skin: pick('skin'), hair: pick('hair'), eye: pick('eye') };
}

// Age from the birth year, to the death year or to currentYear. Null when unknown.
function ageOf(person, currentYear) {
  const birth = ckYear(person.birth);
  let end = currentYear ?? null;
  if (person.dead) {
    const deathYear = ckYear(person.date);
    if (deathYear !== null) end = deathYear;
  }
  if (birth === null || end === null) return null;
  return end - birth;
}

function portraitSvg(p) {
  const { skin, hair, eye, clothing, female, age, uid } = p;
  const child = age !== null && age < 12;
  const bearded = !female && (age === null || age >= 18);
  const veiled = female && (age === null || age >= 16);

  const headRx = child ? 22 : 20;
  const headRy = child ? 22 : 24;
  const headCy = child ? 50 : 48;
  const earX = 50 - headRx + 1;
  const skinShade = mixHex(skin, '#000000', 0.12);
  const featureShade = mixHex(skin, '#000000', 0.35);
  const collar = mixHex(clothing, '#000000', 0.25);
  const greyed = age === null ? 0 : clamp((age - 40) / 30, 0, 0.85);
  const hairTone = mixHex(hair, GREY_HAIR, greyed);
  const cover = veiled ? VEIL : hairTone;

  const eyeAt = (cx) =>
    `<path d="M ${cx - 6} 52 Q ${cx} 47.5 ${cx + 6} 52 Q ${cx} 56.5 ${cx - 6} 52 Z" fill="#fbf8f0" stroke="${FRAME}" stroke-width="0.7"/>` +
    `<circle cx="${cx}" cy="52" r="2" fill="${eye}"/>` +
    `<circle cx="${cx}" cy="52" r="0.9" fill="#1d1812"/>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" aria-hidden="true">` +
    `<defs><clipPath id="${uid}-clip"><rect x="2" y="2" width="96" height="116" rx="7"/></clipPath></defs>` +
    `<rect x="1" y="1" width="98" height="118" rx="8" fill="${PARCHMENT}" stroke="${FRAME}" stroke-width="2"/>` +
    `<g clip-path="url(#${uid}-clip)">` +
    (female ? `<path d="${BACK}" fill="${cover}"/>` : '') +
    `<path d="M 42 60 L 42 84 Q 50 90 58 84 L 58 60 Z" fill="${skinShade}"/>` +
    `<path d="M 12 120 L 12 104 Q 14 86 34 80 L 66 80 Q 86 86 88 104 L 88 120 Z" fill="${clothing}"/>` +
    `<path d="M 38 80 Q 50 94 62 80 L 62 86 Q 50 100 38 86 Z" fill="${collar}"/>` +
    `<ellipse cx="${earX}" cy="${headCy + 4}" rx="4" ry="5.5" fill="${skin}" stroke="${skinShade}" stroke-width="0.8"/>` +
    `<ellipse cx="${100 - earX}" cy="${headCy + 4}" rx="4" ry="5.5" fill="${skin}" stroke="${skinShade}" stroke-width="0.8"/>` +
    `<ellipse cx="50" cy="${headCy}" rx="${headRx}" ry="${headRy}" fill="${skin}"/>` +
    `<ellipse cx="43" cy="${headCy - 9}" rx="8" ry="10" fill="#ffffff" opacity="0.14"/>` +
    `<path d="${female ? CAP_LONG : CAP_SHORT}" fill="${cover}"/>` +
    `<path d="M 35 43 Q 41 40 47 43 M 53 43 Q 59 40 65 43" fill="none" stroke="${hairTone}" stroke-width="2.2" stroke-linecap="round"/>` +
    eyeAt(42) +
    eyeAt(58) +
    `<path d="M 50 54 Q 47.5 59 50.5 60 Q 52 60.5 53 59.5" fill="none" stroke="${featureShade}" stroke-width="1.1" stroke-linecap="round"/>` +
    (bearded
      ? `<path d="M 31 56 Q 31 80 50 83 Q 69 80 69 56 Q 66 66 50 67 Q 34 66 31 56 Z" fill="${hairTone}"/>`
      : '') +
    `<path d="M 44 68 Q 50 71 56 68" fill="none" stroke="#7a3f36" stroke-width="1.4" stroke-linecap="round"/>` +
    `</g></svg>`
  );
}

/**
 * Stylised portrait of a character as a DOM node. Returns the placeholder at once and fills it with
 * an inline SVG when the palettes are loaded. Missing DNA or palettes give neutral colours.
 * person: { dna, female, birth, date, dead }; opts: { size = 120, clothing, currentYear }.
 */
export function avatar(person, { size = 120, clothing, currentYear } = {}) {
  const p = person ?? {};
  const height = Math.round((size * VIEW_H) / VIEW_W);
  const node = h('span', {
    class: 'avatar',
    style: `width:${size}px;height:${height}px`,
    'aria-hidden': 'true',
  });
  const age = ageOf(p, Number.isFinite(currentYear) ? currentYear : null);
  const dress = validHex(clothing) ?? DEFAULT_CLOTHING;
  const uid = `avatar-${++seq}`;

  loadPalettes()
    .then((palettes) => {
      const colours = coloursOf(p.dna, palettes);
      node.innerHTML = portraitSvg({
        ...colours,
        clothing: dress,
        female: Boolean(p.female),
        age,
        uid,
      });
    })
    .catch((err) => {
      console.warn('Portrait non affiché :', err?.message ?? err);
    });
  return node;
}
