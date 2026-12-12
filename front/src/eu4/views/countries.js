import '../eu4.css';
import { query } from '../../core/db.js';
import { h, article, section, wikitable } from '../../core/ui.js';
import { countryWithFlag } from '../links.js';
import { num, muted, TAGLINE } from '../format.js';
import { countryColumns } from '../shared.js';
import { makeT } from '../../core/i18n.js';

const t = makeT({
  fr: {
    title: 'Pays',
    filterPlaceholder: 'Filtrer par nom',
    filterLabel: 'Filtrer les pays par nom',
    headCountry: 'Pays',
    headTag: 'Tag',
    headCities: 'Villes',
    headGovernment: 'Gouvernement',
    headReligion: 'Religion',
    headCulture: 'Culture',
    shown: '{shown} pays affiché(s) sur {total}',
    listTitle: 'Liste des pays',
    noCountries: 'Aucun pays dans la sauvegarde.',
  },
  en: {
    title: 'Countries',
    filterPlaceholder: 'Filter by name',
    filterLabel: 'Filter countries by name',
    headCountry: 'Country',
    headTag: 'Tag',
    headCities: 'Cities',
    headGovernment: 'Government',
    headReligion: 'Religion',
    headCulture: 'Culture',
    shown: '{shown} of {total} countries shown',
    listTitle: 'List of countries',
    noCountries: 'No country in the save file.',
  },
});

export async function render(container) {
  document.title = `${t('title')} — Chronique`;
  const cols = await countryColumns('c.');
  const rows = await query(`SELECT ${cols} FROM eu4_countries c ORDER BY c.num_of_cities DESC NULLS LAST, c.name`);

  const filter = h('input', {
    type: 'search',
    class: 'eu4-filter',
    placeholder: t('filterPlaceholder'),
    'aria-label': t('filterLabel'),
  });
  const count = h('span', { class: 'muted' });

  const table = wikitable(
    [t('headCountry'), t('headTag'), t('headCities'), t('headGovernment'), t('headReligion'), t('headCulture')],
    rows.map((r) => [
      countryWithFlag(r.tag, r.name, r.map_color),
      r.tag || '—',
      num(r.num_of_cities),
      r.government || '—',
      r.religion || '—',
      r.culture || '—',
    ]),
  );

  // Rows are rendered in the same order as `rows`; the filter hides them in place.
  const trs = Array.from(table.tBodies[0].rows);
  trs.forEach((tr, i) => {
    tr.dataset.search = `${rows[i].name ?? ''} ${rows[i].tag ?? ''}`.toLowerCase();
  });

  const apply = () => {
    const q = filter.value.trim().toLowerCase();
    let shown = 0;
    for (const tr of trs) {
      const ok = !q || tr.dataset.search.includes(q);
      tr.hidden = !ok;
      if (ok) shown += 1;
    }
    count.textContent = t('shown', { shown, total: rows.length });
  };
  filter.addEventListener('input', apply);
  apply();

  container.append(
    article(
      t('title'),
      { tagline: TAGLINE },
      section(
        t('listTitle'),
        rows.length ? h('div', { class: 'eu4-filters' }, filter, count) : null,
        rows.length ? table : muted(t('noCountries')),
      ),
    ),
  );
}
