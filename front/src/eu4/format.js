// Display helpers shared by the EU4 views: number formatting, labels and small text builders.
import { h, ckDate } from '../core/ui.js';
import { makeT, lang, fmtNum } from '../core/i18n.js';

const t = makeT({
  fr: {
    tagline: 'Un article de la Chronique.',
    ongoing: 'en cours',
    attackers: 'Attaquants',
    defenders: 'Défenseurs',
  },
  en: {
    tagline: 'An article from Chronique.',
    ongoing: 'ongoing',
    attackers: 'Attackers',
    defenders: 'Defenders',
  },
});

export const TAGLINE = t('tagline');

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

// Formats a number for the current locale display; null or non-numeric shows a dash.
export function num(v) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? fmtNum(Math.round(n)) : '—';
}

// Looks a raw key up in a label map; unknown keys give the fallback.
export function label(map, key, fallback = '—') {
  return key !== null && key !== undefined && hasOwn(map, key) ? map[key] : fallback;
}

export function muted(text) {
  return h('p', { class: 'muted' }, text);
}

export const SIDE_LABEL = {
  fr: { attacker: 'Attaquant', defender: 'Défenseur' },
  en: { attacker: 'Attacker', defender: 'Defender' },
}[lang()];

// Raw wars.outcome values: '1' white peace, '2' attackers won, '3' defenders won. Checked against the province
// transfers on the end date of the player's wars (attacker wars with outcome 2 end with gains).
// Any other value is shown as it is in the save.
const OUTCOME_LABEL = {
  fr: {
    1: 'Paix blanche',
    2: 'Victoire des attaquants',
    3: 'Victoire des défenseurs',
  },
  en: {
    1: 'White peace',
    2: 'Attackers victorious',
    3: 'Defenders victorious',
  },
}[lang()];

// Returns null when the save has no outcome (war still running or unknown).
export function outcomeText(raw) {
  if (raw === null || raw === undefined) return null;
  const key = String(raw).trim();
  if (key === '') return null;
  return label(OUTCOME_LABEL, key, key);
}

// Battle winner from the boolean attacker_won; null means no clear winner in the save.
export function winnerText(attackerWon) {
  if (attackerWon === true) return t('attackers');
  if (attackerWon === false) return t('defenders');
  return '—';
}

// End of a war: its end date, or 'en cours' while it is still active.
export function endText(war) {
  if (war.end_date) return ckDate(war.end_date);
  return war.active ? t('ongoing') : '—';
}
