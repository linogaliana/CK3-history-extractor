// Display helpers shared by the EU4 views: number formatting, French labels and small text builders.
import { h, ckDate } from '../core/ui.js';

export const TAGLINE = 'Un article de la Chronique.';

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

// Formats a number for fr-FR display; null or non-numeric shows a dash.
export function num(v) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n).toLocaleString('fr-FR') : '—';
}

// Looks a raw key up in a label map; unknown keys give the fallback.
export function label(map, key, fallback = '—') {
  return key !== null && key !== undefined && hasOwn(map, key) ? map[key] : fallback;
}

export function muted(text) {
  return h('p', { class: 'muted' }, text);
}

export const SIDE_LABEL = { attacker: 'Attaquant', defender: 'Défenseur' };

// Raw wars.outcome values: '1' white peace, '2' attackers won, '3' defenders won. Checked against the province
// transfers on the end date of the player's wars (attacker wars with outcome 2 end with gains).
// Any other value is shown as it is in the save.
const OUTCOME_LABEL = {
  1: 'Paix blanche',
  2: 'Victoire des attaquants',
  3: 'Victoire des défenseurs',
};

// Returns null when the save has no outcome (war still running or unknown).
export function outcomeText(raw) {
  if (raw === null || raw === undefined) return null;
  const key = String(raw).trim();
  if (key === '') return null;
  return label(OUTCOME_LABEL, key, key);
}

// Battle winner from the boolean attacker_won; null means no clear winner in the save.
export function winnerText(attackerWon) {
  if (attackerWon === true) return 'Attaquants';
  if (attackerWon === false) return 'Défenseurs';
  return '—';
}

// End of a war: its end date, or 'en cours' while it is still active.
export function endText(war) {
  if (war.end_date) return ckDate(war.end_date);
  return war.active ? 'en cours' : '—';
}
