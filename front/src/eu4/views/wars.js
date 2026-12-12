import '../eu4.css';
import { query } from '../../core/db.js';
import { h, ckDate, article, section, wikitable } from '../../core/ui.js';
import { DATE_KEY } from '../sql.js';
import { countryLink, warLink } from '../links.js';
import { endText, TAGLINE } from '../format.js';

export async function render(container) {
  document.title = 'Guerres — Chronique';
  const rows = await query(
    `SELECT w.id, w.name, w.active, w.start_date, w.end_date, w.original_attacker, w.original_defender, ` +
      `w.casus_belli, oa.name AS attacker_name, od.name AS defender_name ` +
      `FROM eu4_wars w ` +
      `LEFT JOIN eu4_countries oa ON oa.tag = w.original_attacker ` +
      `LEFT JOIN eu4_countries od ON od.tag = w.original_defender ` +
      `ORDER BY ${DATE_KEY('w.start_date')} DESC NULLS LAST, w.id DESC`,
  );

  const scope = h(
    'select',
    { 'aria-label': 'Filtrer par état' },
    h('option', { value: 'all' }, 'Toutes les guerres'),
    h('option', { value: 'active' }, 'En cours uniquement'),
  );
  const text = h('input', {
    type: 'search',
    class: 'eu4-filter',
    placeholder: 'Filtrer par nom',
    'aria-label': 'Filtrer les guerres par nom',
  });
  const count = h('span', { class: 'muted' });

  const table = wikitable(
    ['Guerre', 'Début', 'Fin', 'Attaquant', 'Défenseur', 'Casus belli'],
    rows.map((w) => [
      warLink(w.id, w.name),
      ckDate(w.start_date),
      endText(w),
      countryLink(w.original_attacker, w.attacker_name),
      countryLink(w.original_defender, w.defender_name),
      w.casus_belli ? h('code', null, w.casus_belli) : '—',
    ]),
  );

  // Rows are rendered in the same order as `rows`; the filters hide them in place.
  const trs = Array.from(table.tBodies[0].rows);
  trs.forEach((tr, i) => {
    tr.dataset.active = rows[i].active ? '1' : '0';
    tr.dataset.search = String(rows[i].name ?? '').toLowerCase();
  });

  const apply = () => {
    const onlyActive = scope.value === 'active';
    const q = text.value.trim().toLowerCase();
    let shown = 0;
    for (const tr of trs) {
      const ok = (!onlyActive || tr.dataset.active === '1') && (!q || tr.dataset.search.includes(q));
      tr.hidden = !ok;
      if (ok) shown += 1;
    }
    count.textContent = `${shown} guerre(s) affichée(s) sur ${rows.length}`;
  };
  scope.addEventListener('change', apply);
  text.addEventListener('input', apply);
  apply();

  container.append(
    article(
      'Guerres',
      { tagline: TAGLINE },
      section(
        'Liste des guerres',
        h('div', { class: 'eu4-filters' }, scope, text, count),
        rows.length ? table : h('p', { class: 'muted' }, 'Aucune guerre dans la sauvegarde.'),
      ),
    ),
  );
}
