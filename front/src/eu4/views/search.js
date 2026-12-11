import '../eu4.css';
import { query, sqlString } from '../../core/db.js';
import { h, article, section } from '../../core/ui.js';
import { DATE_KEY } from '../sql.js';
import { countryLink, provinceLink, warLink } from '../links.js';
import { muted, TAGLINE } from '../format.js';

const LIMIT = 50;

// Case-insensitive substring search over countries (name, tag), provinces (name) and wars (name).
export async function render(container, params) {
  const q = String(params.q ?? '').trim();
  document.title = q ? `Recherche : ${q} — Chronique` : 'Recherche — Chronique';

  const input = h('input', {
    type: 'search',
    name: 'q',
    value: q,
    placeholder: 'Rechercher dans la Chronique',
    'aria-label': 'Rechercher dans la Chronique',
  });
  const form = h(
    'form',
    {
      class: 'eu4-search-form',
      role: 'search',
      onsubmit: (event) => {
        event.preventDefault();
        window.location.hash = `#/search?q=${encodeURIComponent(input.value.trim())}`;
      },
    },
    input,
    h('button', { type: 'submit' }, 'Rechercher'),
  );

  if (!q) {
    container.append(
      article('Recherche', { tagline: TAGLINE }, section('Recherche', form, muted('Saisissez un terme.'))),
    );
    return;
  }

  const pattern = sqlString(`%${q}%`);
  const [countries, provinces, wars] = await Promise.all([
    query(
      `SELECT c.tag, c.name FROM countries c ` +
        `WHERE c.name ILIKE ${pattern} OR c.tag ILIKE ${pattern} ` +
        `ORDER BY c.name LIMIT ${LIMIT}`,
    ),
    query(
      `SELECT p.id, p.name, p.owner, ow.name AS owner_name FROM provinces p ` +
        `LEFT JOIN countries ow ON ow.tag = p.owner ` +
        `WHERE p.name ILIKE ${pattern} ORDER BY p.name LIMIT ${LIMIT}`,
    ),
    query(
      `SELECT w.id, w.name, w.active, w.start_date FROM wars w ` +
        `WHERE w.name ILIKE ${pattern} ` +
        `ORDER BY ${DATE_KEY('w.start_date')} DESC NULLS LAST, w.id DESC LIMIT ${LIMIT}`,
    ),
  ]);

  const list = (items, empty) => (items.length ? h('ul', null, items) : muted(empty));

  container.append(
    article(
      `Recherche : ${q}`,
      { tagline: TAGLINE },
      section('Recherche', form),
      section(
        'Pays',
        list(
          countries.map((c) => h('li', null, countryLink(c.tag, c.name), ' ', h('span', { class: 'muted' }, c.tag))),
          'Aucun pays trouvé.',
        ),
      ),
      section(
        'Provinces',
        list(
          provinces.map((p) =>
            h('li', null, provinceLink(p.id, p.name), p.owner ? [' — ', countryLink(p.owner, p.owner_name)] : null),
          ),
          'Aucune province trouvée.',
        ),
      ),
      section(
        'Guerres',
        list(
          wars.map((w) => h('li', null, warLink(w.id, w.name))),
          'Aucune guerre trouvée.',
        ),
      ),
    ),
  );
}
