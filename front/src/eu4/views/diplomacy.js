import '../eu4.css';
import { h, ckDate, article, section, wikitable } from '../../core/ui.js';
import { normalizeName } from '../../core/world.js';
import { countryWithFlag } from '../links.js';
import { muted, TAGLINE } from '../format.js';
import { loadAllRelations, kindLabel, kindName, MISSING_DIPLOMACY } from '../diplomacy.js';

const PAGE_SIZE = 500;
// Floods the list: hidden under 'Tous' (casus_belli only when the checkbox is ticked).
const FLOOD_KINDS = new Set(['improve_relation', 'casus_belli']);
const HEADERS = ['Type', 'Pays 1', 'Pays 2', 'Depuis', 'Jusqu’à'];

function relationRow(row) {
  return h(
    'tr',
    null,
    h('td', null, kindLabel(row)),
    h('td', null, countryWithFlag(row.first, row.first_name, row.first_map_color)),
    h('td', null, countryWithFlag(row.second, row.second_name, row.second_map_color)),
    h('td', null, ckDate(row.start_date)),
    h('td', null, ckDate(row.end_date)),
  );
}

// Query string of the non-default filters, written into the hash (#/eu4/diplomatie?type=...).
function hashFor(type, pays, withCb) {
  const q = new URLSearchParams();
  if (type) q.set('type', type);
  if (pays) q.set('pays', pays);
  if (withCb) q.set('cb', '1');
  const qs = q.toString();
  return `#/eu4/diplomatie${qs ? `?${qs}` : ''}`;
}

export async function render(container, params = {}) {
  document.title = 'Diplomatie — Chronique';
  const search = new URLSearchParams(params.search ?? '');

  let relations;
  try {
    relations = await loadAllRelations();
  } catch (err) {
    console.warn(err);
    container.replaceChildren(
      article('Diplomatie', { tagline: TAGLINE }, section('Relations', muted(MISSING_DIPLOMACY))),
    );
    return;
  }

  // Kinds present, most frequent first.
  const counts = new Map();
  for (const row of relations) counts.set(row.kind, (counts.get(row.kind) ?? 0) + 1);
  const kinds = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));

  const typeSelect = h(
    'select',
    { 'aria-label': 'Type de relation' },
    h('option', { value: '' }, 'Tous'),
    kinds.map(([kind, n]) => h('option', { value: kind }, `${kindName(kind)} (${n})`)),
  );
  const initialType = search.get('type') ?? '';
  if (counts.has(initialType)) typeSelect.value = initialType;

  const paysInput = h('input', {
    type: 'search',
    class: 'eu4-filter',
    placeholder: 'Nom ou tag d’un des deux pays',
    'aria-label': 'Filtrer par pays',
  });
  paysInput.value = search.get('pays') ?? '';

  const cbBox = h('input', { type: 'checkbox' });
  cbBox.checked = search.get('cb') === '1';

  const count = h('p', { class: 'muted' });
  const table = wikitable(HEADERS, []);
  const tbody = table.tBodies[0];

  const more = h(
    'button',
    { type: 'button', class: 'eu4-more' },
    'Afficher plus',
  );

  // Rows are matched once against a normalised "name tag name tag" string.
  const prepared = relations.map((row) => ({
    row,
    haystack: normalizeName([row.first_name, row.first, row.second_name, row.second].filter(Boolean).join(' ')),
  }));

  let limit = PAGE_SIZE;

  function matches() {
    const type = typeSelect.value;
    const withCb = cbBox.checked;
    const needle = normalizeName(paysInput.value);
    return prepared.filter(({ row, haystack }) => {
      if (type) {
        if (row.kind !== type) return false;
      } else if (row.kind === 'improve_relation') {
        return false;
      } else if (row.kind === 'casus_belli' && !withCb) {
        return false;
      }
      return !needle || haystack.includes(needle);
    });
  }

  function draw() {
    const list = matches();
    const shown = list.slice(0, limit);
    tbody.replaceChildren(...shown.map(({ row }) => relationRow(row)));
    const parts = [`${list.length} relation(s) affichée(s) sur ${relations.length}`];
    if (list.length > shown.length) parts.push(`${shown.length} premières lignes`);
    count.textContent = parts.join(' — ');
    more.hidden = list.length <= shown.length;
  }

  // Filters are reflected in the hash, so that a filtered view can be reopened.
  function onFilterChange() {
    limit = PAGE_SIZE;
    history.replaceState(
      null,
      '',
      location.pathname + location.search + hashFor(typeSelect.value, paysInput.value.trim(), cbBox.checked),
    );
    draw();
  }

  typeSelect.addEventListener('change', onFilterChange);
  paysInput.addEventListener('input', onFilterChange);
  cbBox.addEventListener('change', onFilterChange);
  more.addEventListener('click', () => {
    limit += PAGE_SIZE;
    draw();
  });

  const filters = h(
    'div',
    { class: 'eu4-filters' },
    h('label', null, 'Type ', typeSelect),
    h('label', null, 'Pays ', paysInput),
    h('label', null, cbBox, ' Inclure les casus belli'),
  );

  draw();

  container.replaceChildren(
    article(
      'Diplomatie',
      { tagline: TAGLINE },
      section(
        'Relations entre pays',
        filters,
        count,
        relations.length ? table : muted('Aucune relation dans la sauvegarde.'),
        more,
      ),
    ),
  );
}
