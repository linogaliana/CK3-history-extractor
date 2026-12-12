import './filterTable.css';
import { h, wikitable } from './ui.js';
import { makeT } from './i18n.js';

const t = makeT({
  fr: {
    empty: 'Aucune ligne ne correspond aux filtres.',
    countOf: ({ visible, total }) => `${visible} sur ${total}`,
    collapse: 'Réduire',
    showAll: ({ count }) => `Afficher les ${count} lignes`,
  },
  en: {
    empty: 'No row matches the filters.',
    countOf: ({ visible, total }) => `${visible} of ${total}`,
    collapse: 'Collapse',
    showAll: ({ count }) => `Show all ${count} rows`,
  },
});

// Filterable table with a row cap.
// rows: [{ cells: [string|Node, ...], values: { [filterKey]: string } }]
// filters: [{ key, label, options: [{ value, label }], selected?: string[] }]  (selected defaults to every option)
// cap: number of rows shown before the "show all" button. empty: text when no row matches.
export function filterTable({ headers, rows, filters = [], cap = 10, empty = t('empty') }) {
  // Selected values per filter, kept in closure state.
  const selections = filters.map((f) => new Set(f.selected ?? f.options.map((o) => o.value)));
  const chips = []; // { button, filterIndex, value }
  let expanded = false;

  // Number of rows having this value for the filter.
  const countOf = (filter, value) => rows.filter((row) => row.values?.[filter.key] === value).length;

  // Values each filter knows: a row whose value is missing or not among the options cannot be filtered out.
  const known = filters.map((f) => new Set(f.options.map((o) => o.value)));
  // A row is visible when, for every filter, its value is selected (or unknown to the filter).
  const isVisible = (row) =>
    filters.every((f, i) => {
      const value = row.values?.[f.key];
      return !known[i].has(value) || selections[i].has(value);
    });

  // Options used by at least one row, with their row count.
  const groups = filters.map((f) =>
    f.options.map((o) => ({ ...o, count: countOf(f, o.value) })).filter((o) => o.count > 0),
  );
  // A group is shown when it offers a choice, or when its default selection hides some rows (so they can be
  // brought back). The bar is left out when no group is shown.
  const shownGroup = groups.map((g, i) => g.length > 1 || g.some((o) => !selections[i].has(o.value)));
  const showFilters = shownGroup.some(Boolean);

  const results = h('div', { class: 'ft-results' });

  // Rebuild the count, table or empty message and the "show all" button.
  function renderResults() {
    // Remove the old content first: cell nodes can only live in one place.
    results.replaceChildren();
    const visible = rows.filter(isVisible);
    const shown = expanded ? visible : visible.slice(0, cap);
    const parts = [
      visible.length < rows.length ? h('span', { class: 'ft-count' }, t('countOf', { visible: visible.length, total: rows.length })) : null,
      visible.length === 0
        ? (typeof empty === 'string' ? h('p', { class: 'muted' }, empty) : empty)
        : wikitable(headers, shown.map((row) => row.cells)),
      visible.length > cap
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
            expanded ? t('collapse') : t('showAll', { count: visible.length }),
          )
        : null,
    ];
    results.append(...parts.filter((part) => part !== null));
  }

  // Toggle one chip, then refresh the chips' aria-pressed and the results.
  function onChip(filterIndex, value) {
    const set = selections[filterIndex];
    if (set.has(value)) set.delete(value);
    else set.add(value);
    for (const chip of chips) {
      chip.button.setAttribute('aria-pressed', String(selections[chip.filterIndex].has(chip.value)));
    }
    renderResults();
  }

  const bar = showFilters
    ? h(
        'div',
        { class: 'ft-filters' },
        filters.map((f, i) =>
          !shownGroup[i]
            ? null
            : h(
                'div',
                { class: 'ft-group' },
                h('span', { class: 'ft-label' }, f.label),
                groups[i].map((o) => {
                  const button = h(
                    'button',
                    {
                      type: 'button',
                      class: 'ft-chip',
                      'aria-pressed': String(selections[i].has(o.value)),
                      onclick: () => onChip(i, o.value),
                    },
                    `${o.label} (${o.count})`,
                  );
                  chips.push({ button, filterIndex: i, value: o.value });
                  return button;
                }),
              ),
        ),
      )
    : null;

  renderResults();
  return h('div', { class: 'filter-table' }, bar, results);
}
