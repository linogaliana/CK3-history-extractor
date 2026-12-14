import '../../core/filterTable.css';
import { h, plainLink, article, section, wikitable } from '../../core/ui.js';
import { makeT, fmtNum } from '../../core/i18n.js';
import { accoladeName, attributeLabel, tryQuery, rowsById, linkOrNull } from '../labels.js';

const t = makeT({
  fr: {
    'pageTitle': 'Distinctions de chevalerie — Chronique',
    'title': 'Distinctions de chevalerie',
    'intro': ({ count }) => `La sauvegarde contient ${count} distinction${count > 1 ? 's' : ''} de chevalerie, classées par gloire.`,
    'intro.none': 'Aucune distinction de chevalerie dans cette sauvegarde.',
    'filter.search': 'Rechercher une distinction…',
    'filter.name': 'Nom',
    'filter.attribute': 'Attribut principal',
    'filter.allAttributes': 'Tous les attributs',
    'count.of': ({ visible, total }) => `${visible} sur ${total}`,
    'empty': 'Aucune distinction ne correspond aux filtres.',
    'more.show': ({ count }) => `Afficher les ${count} lignes`,
    'more.hide': 'Réduire',
    'table.name': 'Distinction',
    'table.attributes': 'Attributs',
    'table.glory': 'Gloire',
    'table.knight': 'Chevalier actuel',
    'table.owner': 'Suzerain',
    'table.house': 'Maison',
  },
  en: {
    'pageTitle': 'Knightly accolades — Chronicle',
    'title': 'Knightly accolades',
    'intro': ({ count }) => `The save holds ${count} knightly accolade${count > 1 ? 's' : ''}, ranked by glory.`,
    'intro.none': 'No knightly accolade in this save.',
    'filter.search': 'Search an accolade…',
    'filter.name': 'Name',
    'filter.attribute': 'Primary attribute',
    'filter.allAttributes': 'All attributes',
    'count.of': ({ visible, total }) => `${visible} of ${total}`,
    'empty': 'No accolade matches the filters.',
    'more.show': ({ count }) => `Show all ${count} rows`,
    'more.hide': 'Collapse',
    'table.name': 'Accolade',
    'table.attributes': 'Attributes',
    'table.glory': 'Glory',
    'table.knight': 'Current knight',
    'table.owner': 'Liege',
    'table.house': 'House',
  },
});

// Rows shown before the "show all" button.
const CAP = 10;

const dash = () => h('span', { class: 'muted' }, '—');

// Filter bar (name text, primary attribute) over a capped table, rebuilt on each change.
// entries: [{ primary, search, cells() }]; attributes: [{ value, label, count }].
function accoladeList(entries, attributes) {
  const headers = [
    t('table.name'),
    t('table.attributes'),
    t('table.glory'),
    t('table.knight'),
    t('table.owner'),
    t('table.house'),
  ];
  const results = h('div', { class: 'ft-results' });
  let attribute = '';
  let text = '';
  let expanded = false;

  function renderResults() {
    const visible = entries.filter(
      (e) => (!attribute || e.primary === attribute) && (!text || e.search.includes(text)),
    );
    const shown = expanded ? visible : visible.slice(0, CAP);
    const parts = [
      visible.length < entries.length
        ? h('span', { class: 'ft-count' }, t('count.of', { visible: visible.length, total: entries.length }))
        : null,
      visible.length === 0 ? h('p', { class: 'muted' }, t('empty')) : wikitable(headers, shown.map((e) => e.cells())),
      visible.length > CAP
        ? h(
            'button',
            {
              type: 'button',
              class: 'ft-more',
              onclick: () => {
                expanded = !expanded;
                renderResults();
              },
            },
            expanded ? t('more.hide') : t('more.show', { count: visible.length }),
          )
        : null,
    ];
    // Remove the old content first: cell nodes are built anew on each render.
    results.replaceChildren(...parts.filter((part) => part !== null));
  }

  const search = h('input', {
    type: 'search',
    placeholder: t('filter.search'),
    'aria-label': t('filter.name'),
    oninput: (event) => {
      text = event.target.value.trim().toLowerCase();
      expanded = false;
      renderResults();
    },
  });
  const select = h(
    'select',
    {
      'aria-label': t('filter.attribute'),
      onchange: (event) => {
        attribute = event.target.value;
        expanded = false;
        renderResults();
      },
    },
    h('option', { value: '' }, t('filter.allAttributes')),
    attributes.map((o) => h('option', { value: o.value }, `${o.label} (${o.count})`)),
  );

  renderResults();
  return h('div', { class: 'filter-table' }, h('div', { class: 'ft-filters' }, search, select), results);
}

export async function render(root) {
  document.title = t('pageTitle');
  const accolades = await tryQuery('SELECT * FROM accolades ORDER BY glory DESC NULLS LAST');
  const [chars, houses] = await Promise.all([
    rowsById(
      'characters',
      'id, name',
      accolades.flatMap((a) => [a.owner, a.acclaimed]),
    ),
    rowsById('houses', 'id, name', accolades.map((a) => a.house)),
  ]);

  // Attribute options (one per primary attribute, with its count), and the list entries.
  const attributes = new Map();
  const entries = accolades.map((a) => {
    const primary = attributeLabel(a.primary, a.primary_name);
    const secondary = a.secondary ? attributeLabel(a.secondary, a.secondary_name) : '';
    if (a.primary) {
      const option = attributes.get(a.primary) ?? { value: a.primary, label: primary, count: 0 };
      option.count += 1;
      attributes.set(a.primary, option);
    }
    const name = accoladeName(a);
    return {
      primary: a.primary ?? '',
      search: `${name} ${primary} ${secondary}`.toLowerCase(),
      cells: () => [
        plainLink('accolade', { id: Number(a.id), name }),
        secondary ? `${primary} · ${secondary}` : primary,
        a.glory != null ? fmtNum(a.glory) : '—',
        linkOrNull('character', a.acclaimed, chars) ?? dash(),
        linkOrNull('character', a.owner, chars) ?? dash(),
        linkOrNull('house', a.house, houses) ?? dash(),
      ],
    };
  });
  const options = [...attributes.values()].sort((x, y) => x.label.localeCompare(y.label));

  root.append(
    article(
      t('title'),
      { lead: h('p', null, accolades.length ? t('intro', { count: accolades.length }) : t('intro.none')) },
      section(null, accolades.length ? accoladeList(entries, options) : null),
    ),
  );
}
