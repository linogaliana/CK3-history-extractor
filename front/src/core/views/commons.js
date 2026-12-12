// "Pages communes": index of the states and dynasties shared by CK3 and EU4 (route #/etats).
// The helpers exported here are also used by the state and merged dynasty pages.
import './commons.css';
import { h, link, article, section, wikitable, chips } from '../ui.js';
import { allStates, allDynasties, stateLink, dynastyLink } from '../world.js';

export const TIER_FR = { Empire: 'Empire', Kingdom: 'Royaume', Duchy: 'Duché' };

// Sort key for "Y.M.D" dates (CK3 and EU4 share the format); null or unparsable dates sort last.
export function dateKey(s) {
  if (!s) return Infinity;
  const [y, m, d] = String(s).split('.').map(Number);
  if (!Number.isFinite(y)) return Infinity;
  return y * 10000 + (m || 0) * 100 + (d || 0);
}

export function eu4CountryLink(tag, name) {
  return h('a', { class: 'ref ref-country', href: `#/eu4/country/${encodeURIComponent(tag)}` }, name || tag);
}

// EU4 ruler display name: the regnal name when the save has one, else the plain name.
export function rulerName(r) {
  return r.monarch_name || r.name || '—';
}

function notFoundNote() {
  return h(
    'p',
    { class: 'common-note' },
    'Les pages communes apparaissent lorsque les données de Crusader Kings III et d’Europa Universalis IV sont chargées toutes les deux.',
  );
}

function statesTable(states) {
  return wikitable(
    ['Page commune', 'Royaume CK3', 'Pays EU4'],
    states.map((s) => [
      stateLink(s.tag, s.eu4Name),
      h('span', null, `${TIER_FR[s.ck3Tier] ?? s.ck3Tier} `, link('title', { id: s.ck3TitleId, name: s.ck3Name })),
      eu4CountryLink(s.tag, s.eu4Name),
    ]),
  );
}

function dynastiesTable(dynasties) {
  return wikitable(
    ['Page commune', 'Type CK3', 'Noms EU4'],
    dynasties.map((d) => [
      dynastyLink(d.id, d.name),
      d.ck3Kind === 'house' ? 'Maison' : 'Dynastie',
      chips(d.eu4Names),
    ]),
  );
}

export async function render(root, params) {
  document.title = 'Pages communes — Chronique';
  const [states, dynasties] = await Promise.all([allStates(), allDynasties()]);

  const sortedStates = [...states].sort((a, b) => a.eu4Name.localeCompare(b.eu4Name, 'fr'));
  const sortedDynasties = [...dynasties].sort((a, b) => a.name.localeCompare(b.name, 'fr'));

  const intro = h(
    'p',
    null,
    'Les pages communes réunissent sous un même nom un élément de Crusader Kings III et l’élément de même nom ' +
      'dans Europa Universalis IV : un royaume, un empire ou un duché de CK3 et le pays EU4 du même nom ; ' +
      'une maison ou une dynastie de CK3 et la dynastie EU4 du même nom. ' +
      'Une correspondance erronée se corrige dans le fichier data/correspondances.json (voir le README du front).',
  );

  root.append(
    article(
      'Pages communes',
      { lead: intro },
      section(
        'Royaumes et pays',
        sortedStates.length
          ? statesTable(sortedStates)
          : h('p', { class: 'muted' }, 'Aucun pays commun.'),
        sortedStates.length ? null : notFoundNote(),
      ),
      section(
        'Dynasties et maisons',
        sortedDynasties.length
          ? dynastiesTable(sortedDynasties)
          : h('p', { class: 'muted' }, 'Aucune dynastie commune.'),
      ),
    ),
  );
}
