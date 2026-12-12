import '../eu4.css';
import { query } from '../../core/db.js';
import { h, article, section, wikitable } from '../../core/ui.js';
import { countryWithFlag } from '../links.js';
import { num, muted, TAGLINE } from '../format.js';
import { countryColumns } from '../shared.js';

export async function render(container) {
  document.title = 'Pays — Chronique';
  const cols = await countryColumns('c.');
  const rows = await query(`SELECT ${cols} FROM eu4_countries c ORDER BY c.num_of_cities DESC NULLS LAST, c.name`);

  const filter = h('input', {
    type: 'search',
    class: 'eu4-filter',
    placeholder: 'Filtrer par nom',
    'aria-label': 'Filtrer les pays par nom',
  });
  const count = h('span', { class: 'muted' });

  const table = wikitable(
    ['Pays', 'Tag', 'Villes', 'Gouvernement', 'Religion', 'Culture'],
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
    count.textContent = `${shown} pays affiché(s) sur ${rows.length}`;
  };
  filter.addEventListener('input', apply);
  apply();

  container.append(
    article(
      'Pays',
      { tagline: TAGLINE },
      section(
        'Liste des pays',
        rows.length ? h('div', { class: 'eu4-filters' }, filter, count) : null,
        rows.length ? table : muted('Aucun pays dans la sauvegarde.'),
      ),
    ),
  );
}
