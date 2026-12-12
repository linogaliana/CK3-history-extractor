import '../eu4.css';
import { query, sqlId } from '../../core/db.js';
import { h, ckDate, article, section, infobox, wikitable } from '../../core/ui.js';
import { DATE_KEY, coalesceSql } from '../sql.js';
import { countryLink } from '../links.js';
import { num, muted, TAGLINE } from '../format.js';
import { loadBattles, battlesTable } from '../shared.js';

// Ownership history: the initial owner (no date) comes first, then changes in date order.
function ownerHistory(id) {
  return query(
    `SELECT po."date", po.owner, c.name AS owner_name ` +
      `FROM eu4_province_owners po LEFT JOIN eu4_countries c ON c.tag = po.owner ` +
      `WHERE po.province_id = ${id} ` +
      `ORDER BY CASE WHEN po."date" IS NULL THEN 0 ELSE 1 END, ${DATE_KEY('po."date"')}`,
  );
}

const n = (v) => Number(v) || 0;

export async function render(container, params) {
  const sid = sqlId(params.id);
  const culture = await coalesceSql('eu4_provinces', 'culture_name', 'culture', 'p.');
  const religion = await coalesceSql('eu4_provinces', 'religion_name', 'religion', 'p.');
  const tradeGoods = await coalesceSql('eu4_provinces', 'trade_goods_name', 'trade_goods', 'p.');

  const [p] = await query(
    `SELECT p.id, p.name, p.owner, p.controller, ${culture} AS culture, ${religion} AS religion, ` +
      `p.base_tax, p.base_production, p.base_manpower, ${tradeGoods} AS trade_goods, p.is_city, ` +
      `ow.name AS owner_name, ct.name AS controller_name ` +
      `FROM eu4_provinces p ` +
      `LEFT JOIN eu4_countries ow ON ow.tag = p.owner ` +
      `LEFT JOIN eu4_countries ct ON ct.tag = p.controller ` +
      `WHERE p.id = ${sid}`,
  );
  if (!p) throw new Error('Province introuvable');

  const [owners, battles] = await Promise.all([
    ownerHistory(sid),
    loadBattles(`b.location = ${sid}`),
  ]);

  const name = p.name || `Province ${p.id}`;
  document.title = `${name} — Chronique`;

  const development = n(p.base_tax) + n(p.base_production) + n(p.base_manpower);
  const infoRows = [
    ['Propriétaire', p.owner ? countryLink(p.owner, p.owner_name) : null],
    ['Contrôleur', p.controller ? countryLink(p.controller, p.controller_name) : null],
    ['Culture', p.culture],
    ['Religion', p.religion],
    ['Type', p.is_city == null ? null : p.is_city ? 'Ville' : 'Territoire'],
    ['Biens commerciaux', p.trade_goods],
    { header: 'Développement' },
    ['Total', num(development)],
    ['Impôts', num(p.base_tax)],
    ['Production', num(p.base_production)],
    ['Main-d’œuvre', num(p.base_manpower)],
  ];

  const lead = h(
    'p',
    null,
    h('b', null, name),
    p.is_city ? ' est une ville' : ' est une province',
    p.owner ? [' appartenant à ', countryLink(p.owner, p.owner_name)] : null,
    '.',
  );

  const ownersBody = owners.length
    ? wikitable(
        ['Date', 'Propriétaire'],
        owners.map((o) => [
          o.date ? ckDate(o.date) : 'Au début de l’historique',
          countryLink(o.owner, o.owner_name),
        ]),
      )
    : muted('Aucun historique de propriété.');

  container.append(
    article(
      name,
      {
        tagline: TAGLINE,
        infobox: infobox(name, infoRows, { subtitle: 'Province' }),
        lead,
      },
      section('Historique des propriétaires', ownersBody),
      section(
        'Batailles',
        battles.length ? battlesTable(battles, 'province') : muted('Aucune bataille dans cette province.'),
      ),
    ),
  );
}
