import '../eu4.css';
import { query, sqlId } from '../../core/db.js';
import { h, ckDate, article, section, infobox, wikitable } from '../../core/ui.js';
import { DATE_KEY, coalesceSql } from '../sql.js';
import { countryWithFlag } from '../links.js';
import { num, muted, TAGLINE } from '../format.js';
import { loadBattles, battlesTable } from '../shared.js';
import { makeT } from '../../core/i18n.js';

const t = makeT({
  fr: {
    notFound: 'Province introuvable',
    provinceFallback: 'Province {id}',
    isCity: ' est une ville',
    isProvince: ' est une province',
    ownedBy: ' appartenant à ',
    headOwner: 'Propriétaire',
    beginningOfHistory: 'Au début de l’historique',
    noOwnerHistory: 'Aucun historique de propriété.',
    owner: 'Propriétaire',
    controller: 'Contrôleur',
    culture: 'Culture',
    religion: 'Religion',
    type: 'Type',
    city: 'Ville',
    territory: 'Territoire',
    tradeGoods: 'Biens commerciaux',
    development: 'Développement',
    total: 'Total',
    taxes: 'Impôts',
    production: 'Production',
    manpower: 'Main-d’œuvre',
    subtitle: 'Province',
    ownersSection: 'Historique des propriétaires',
    battles: 'Batailles',
    noBattles: 'Aucune bataille dans cette province.',
  },
  en: {
    notFound: 'Province not found',
    provinceFallback: 'Province {id}',
    isCity: ' is a city',
    isProvince: ' is a province',
    ownedBy: ' owned by ',
    headOwner: 'Owner',
    beginningOfHistory: 'At the start of the history',
    noOwnerHistory: 'No ownership history.',
    owner: 'Owner',
    controller: 'Controller',
    culture: 'Culture',
    religion: 'Religion',
    type: 'Type',
    city: 'City',
    territory: 'Territory',
    tradeGoods: 'Trade goods',
    development: 'Development',
    total: 'Total',
    taxes: 'Taxes',
    production: 'Production',
    manpower: 'Manpower',
    subtitle: 'Province',
    ownersSection: 'Ownership history',
    battles: 'Battles',
    noBattles: 'No battle in this province.',
  },
});

// Ownership history: the initial owner (no date) comes first, then changes in date order.
function ownerHistory(id) {
  return query(
    `SELECT po."date", po.owner, c.name AS owner_name, c.map_color AS owner_map_color ` +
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
      `ow.name AS owner_name, ct.name AS controller_name, ow.map_color AS owner_map_color, ct.map_color AS controller_map_color ` +
      `FROM eu4_provinces p ` +
      `LEFT JOIN eu4_countries ow ON ow.tag = p.owner ` +
      `LEFT JOIN eu4_countries ct ON ct.tag = p.controller ` +
      `WHERE p.id = ${sid}`,
  );
  if (!p) throw new Error(t('notFound'));

  const [owners, battles] = await Promise.all([
    ownerHistory(sid),
    loadBattles(`b.location = ${sid}`),
  ]);

  const name = p.name || t('provinceFallback', { id: p.id });
  document.title = `${name} — Chronique`;

  const development = n(p.base_tax) + n(p.base_production) + n(p.base_manpower);
  const infoRows = [
    [t('owner'), p.owner ? countryWithFlag(p.owner, p.owner_name, p.owner_map_color) : null],
    [t('controller'), p.controller ? countryWithFlag(p.controller, p.controller_name, p.controller_map_color) : null],
    [t('culture'), p.culture],
    [t('religion'), p.religion],
    [t('type'), p.is_city == null ? null : p.is_city ? t('city') : t('territory')],
    [t('tradeGoods'), p.trade_goods],
    { header: t('development') },
    [t('total'), num(development)],
    [t('taxes'), num(p.base_tax)],
    [t('production'), num(p.base_production)],
    [t('manpower'), num(p.base_manpower)],
  ];

  const lead = h(
    'p',
    null,
    h('b', null, name),
    p.is_city ? t('isCity') : t('isProvince'),
    p.owner ? [t('ownedBy'), countryWithFlag(p.owner, p.owner_name, p.owner_map_color)] : null,
    '.',
  );

  const ownersBody = owners.length
    ? wikitable(
        ['Date', t('headOwner')],
        owners.map((o) => [
          o.date ? ckDate(o.date) : t('beginningOfHistory'),
          countryWithFlag(o.owner, o.owner_name, o.owner_map_color),
        ]),
      )
    : muted(t('noOwnerHistory'));

  container.append(
    article(
      name,
      {
        tagline: TAGLINE,
        infobox: infobox(name, infoRows, { subtitle: t('subtitle') }),
        lead,
      },
      section(t('ownersSection'), ownersBody),
      section(
        t('battles'),
        battles.length ? battlesTable(battles, 'province') : muted(t('noBattles')),
      ),
    ),
  );
}
