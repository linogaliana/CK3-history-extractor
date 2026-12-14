import { query, sqlId } from '../../core/db.js';
import { h, ckDate, ckYear, article, section, infobox, wikitable } from '../../core/ui.js';
import { makeT, fmtNum } from '../../core/i18n.js';
import { accoladeName, attributeLabel, tryQuery, rowsById, linkOrNull } from '../labels.js';

const t = makeT({
  fr: {
    'error.notFound': 'Distinction introuvable',
    'pageTitle': '{name} — Chronique',
    'quoted': '« {name} »',
    'lead.isA': ' est une distinction de chevalerie',
    'lead.first': ({ year }) => ` créée en ${year}`,
    'lead.holders': ({ count }) => `, portée successivement par ${count} chevalier${count > 1 ? 's' : ''}`,
    'lead.none': ', pas encore portée par un chevalier',
    'info.subtitle': 'Distinction de chevalerie',
    'info.primary': 'Attribut principal',
    'info.secondary': 'Attribut secondaire',
    'info.glory': 'Gloire',
    'info.owner': 'Suzerain',
    'info.knight': 'Chevalier actuel',
    'info.successor': 'Successeur désigné',
    'info.house': 'Maison',
    'info.dynasty': 'Dynastie',
    'info.culture': 'Culture',
    'info.faith': 'Religion',
    'section.holders': 'Titulaires',
    'table.no': 'N°',
    'table.knight': 'Chevalier',
    'table.date': 'Date',
    'table.born': 'Naissance',
    'table.died': 'Mort',
    'empty.holders': 'Aucun titulaire connu.',
  },
  en: {
    'error.notFound': 'Accolade not found',
    'pageTitle': '{name} — Chronicle',
    'quoted': '“{name}”',
    'lead.isA': ' is a knightly accolade',
    'lead.first': ({ year }) => ` created in ${year}`,
    'lead.holders': ({ count }) => `, held successively by ${count} knight${count > 1 ? 's' : ''}`,
    'lead.none': ', not yet held by any knight',
    'info.subtitle': 'Knightly accolade',
    'info.primary': 'Primary attribute',
    'info.secondary': 'Secondary attribute',
    'info.glory': 'Glory',
    'info.owner': 'Liege',
    'info.knight': 'Current knight',
    'info.successor': 'Designated successor',
    'info.house': 'House',
    'info.dynasty': 'Dynasty',
    'info.culture': 'Culture',
    'info.faith': 'Faith',
    'section.holders': 'Holders',
    'table.no': 'No.',
    'table.knight': 'Knight',
    'table.date': 'Date',
    'table.born': 'Born',
    'table.died': 'Died',
    'empty.holders': 'No known holder.',
  },
});

// Year of a 'Y.M.D' date as text, or a dash.
function yearText(s) {
  const y = ckYear(s);
  return y === null ? '—' : String(y);
}

export async function render(root, params) {
  const sid = sqlId(params.id);
  const rows = await query(`SELECT * FROM accolades WHERE id = ${sid}`);
  const a = rows[0];
  if (!a) throw new Error(t('error.notFound'));
  const name = accoladeName(a);
  document.title = t('pageTitle', { name });

  // Holders in position order (0 is the first knight). The table is optional.
  const holders = (
    await tryQuery(
      `SELECT ah."character" AS holder, ah.date AS date, ah."position" AS position
       FROM accolade_holders ah
       WHERE ah.accolade_id = ${sid}`,
    )
  ).sort((x, y) => Number(x.position) - Number(y.position));

  const [chars, houses, cultures, faiths] = await Promise.all([
    rowsById('characters', 'id, name, birth, date, dead', [
      a.owner,
      a.acclaimed,
      a.successor,
      ...holders.map((x) => x.holder),
    ]),
    rowsById('houses', 'id, name, parent.id AS dynasty_id', [a.house]),
    rowsById('cultures', 'id, name', [a.culture]),
    rowsById('faiths', 'id, name', [a.faith]),
  ]);
  const house = a.house != null ? (houses.get(Number(a.house)) ?? null) : null;
  const dynasties = await rowsById('dynasties', 'id, name', [house?.dynasty_id]);

  const firstYear = holders.length ? ckYear(holders[0].date) : null;
  const leadNode = h(
    'p',
    null,
    h('b', null, t('quoted', { name })),
    t('lead.isA'),
    firstYear !== null ? t('lead.first', { year: firstYear }) : null,
    holders.length ? t('lead.holders', { count: holders.length }) : t('lead.none'),
    '.',
  );

  const infoRows = [
    [t('info.primary'), attributeLabel(a.primary, a.primary_name)],
    [t('info.secondary'), a.secondary ? attributeLabel(a.secondary, a.secondary_name) : null],
    [t('info.glory'), a.glory != null ? fmtNum(a.glory) : null],
    [t('info.owner'), linkOrNull('character', a.owner, chars)],
    [t('info.knight'), linkOrNull('character', a.acclaimed, chars)],
    [t('info.successor'), linkOrNull('character', a.successor, chars)],
    [t('info.house'), linkOrNull('house', a.house, houses)],
    [t('info.dynasty'), linkOrNull('dynasty', house?.dynasty_id, dynasties)],
    [t('info.culture'), linkOrNull('culture', a.culture, cultures)],
    [t('info.faith'), linkOrNull('faith', a.faith, faiths)],
  ];

  const holderRows = holders.map((x, i) => {
    const c = chars.get(Number(x.holder)) ?? null;
    return [
      String(i + 1),
      linkOrNull('character', x.holder, chars) ?? '—',
      ckDate(x.date),
      c ? yearText(c.birth) : '—',
      c && c.dead ? yearText(c.date) : '—',
    ];
  });

  root.append(
    article(
      name,
      {
        infobox: infobox(name, infoRows, { subtitle: t('info.subtitle') }),
        lead: leadNode,
      },
      section(
        t('section.holders'),
        holders.length
          ? wikitable(
              [t('table.no'), t('table.knight'), t('table.date'), t('table.born'), t('table.died')],
              holderRows,
            )
          : h('p', { class: 'muted' }, t('empty.holders')),
      ),
    ),
  );
}
