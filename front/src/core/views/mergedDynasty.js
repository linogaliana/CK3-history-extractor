// Common dynasty page: a CK3 house or dynasty and the EU4 dynasties of the same name (route #/dynastie/<id>).
import './commons.css';
import { query, sqlId, sqlString } from '../db.js';
import { h, link, ckDate, article, section, infobox, wikitable, chips } from '../ui.js';
import { allDynasties } from '../world.js';
import { makeT, fmtNum } from '../i18n.js';
import { dateKey, eu4CountryLink, rulerName } from './commons.js';

const t = makeT({
  fr: {
    noPage: 'Aucune page commune pour cette dynastie.',
    sharedPage: 'Page commune',
    sharedPageTitle: 'Page commune — Chronique',
    sharedDynasty: 'Dynastie commune',
    kindHouse: 'maison',
    kindDynasty: 'dynastie',
    house: 'Maison',
    dynasty: 'Dynastie',
    type: 'Type',
    foundation: 'Fondation',
    motto: 'Devise',
    currentHead: 'Chef actuel',
    members: 'Membres',
    prestige: 'Prestige',
    totalPrestige: 'Prestige total',
    dynastyNames: 'Noms de dynastie',
    leadBefore: 'La {kind} ',
    leadAfter: ({ plural }) =>
      `de Crusader Kings III se poursuit dans Europa Universalis IV, sous ${plural ? 'les noms ' : 'le nom '}`,
    ongoing: 'en cours',
    noLeader: 'Aucun chef connu.',
    noSovereign: 'Aucun souverain connu.',
    colName: 'Nom',
    colCountry: 'Pays',
    colReign: 'Règne',
  },
  en: {
    noPage: 'No shared page for this dynasty.',
    sharedPage: 'Shared page',
    sharedPageTitle: 'Shared page — Chronique',
    sharedDynasty: 'Shared dynasty',
    kindHouse: 'house',
    kindDynasty: 'dynasty',
    house: 'House',
    dynasty: 'Dynasty',
    type: 'Type',
    foundation: 'Foundation',
    motto: 'Motto',
    currentHead: 'Current head',
    members: 'Members',
    prestige: 'Prestige',
    totalPrestige: 'Total prestige',
    dynastyNames: 'Dynasty names',
    leadBefore: 'The {kind} ',
    leadAfter: ({ plural }) =>
      `of Crusader Kings III continues in Europa Universalis IV, under ${plural ? 'the names ' : 'the name '}`,
    ongoing: 'ongoing',
    noLeader: 'No known head.',
    noSovereign: 'No known sovereign.',
    colName: 'Name',
    colCountry: 'Country',
    colReign: 'Reign',
  },
});

const ID_RE = /^([hd])(\d+)$/;

function num(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? fmtNum(Math.round(n)) : null;
}

export async function render(root, params) {
  const entry = ID_RE.test(String(params.id ?? ''))
    ? (await allDynasties()).find((d) => d.id === params.id)
    : null;
  if (!entry) {
    document.title = t('sharedPageTitle');
    root.append(article(t('sharedPage'), {}, h('p', { class: 'muted' }, t('noPage'))));
    return;
  }

  const isHouse = entry.ck3Kind === 'house';
  const ck3Table = isHouse ? 'houses' : 'dynasties';
  const [ck3Rows, rulers] = await Promise.all([
    query(`SELECT * FROM ${ck3Table} WHERE id = ${sqlId(entry.ck3Id)}`),
    query(
      `SELECT r.name, r.monarch_name, r.dynasty, r.tag, r."date", r.reign_end, c.name AS country_name ` +
        `FROM eu4_rulers r LEFT JOIN eu4_countries c ON c.tag = r.tag ` +
        `WHERE r.kind = 'monarch' AND r.dynasty IN (${entry.eu4Names.map((n) => sqlString(n)).join(', ')})`,
    ),
  ]);
  const ck3 = ck3Rows[0] ?? null;
  const name = entry.name;
  document.title = `${name} — Chronique`;

  const leaders = (Array.isArray(ck3?.leaders) ? ck3.leaders : []).filter((l) => l && l.id != null);
  const parent = isHouse && ck3?.parent && ck3.parent.id != null ? ck3.parent : null;
  const kindWord = isHouse ? t('kindHouse') : t('kindDynasty');

  const infoRows = [
    { header: 'Crusader Kings III' },
    [t('type'), isHouse ? t('house') : t('dynasty')],
    [t('dynasty'), parent ? link('dynasty', parent) : null],
    [t('foundation'), isHouse && ck3?.found_date ? ckDate(ck3.found_date) : null],
    [t('motto'), ck3?.motto ? h('em', null, ck3.motto) : null],
    [t('currentHead'), leaders.length ? link('character', leaders[leaders.length - 1]) : null],
    [t('members'), num(ck3?.members)],
    [t('prestige'), num(ck3?.prestige)],
    [t('totalPrestige'), num(ck3?.prestige_tot)],
    { header: 'Europa Universalis IV' },
    [t('dynastyNames'), chips(entry.eu4Names)],
  ];

  const lead = h(
    'p',
    null,
    t('leadBefore', { kind: kindWord }),
    h('b', null, name),
    ' ',
    t('leadAfter', { plural: entry.eu4Names.length > 1 }),
    chips(entry.eu4Names),
    '.',
  );

  const sortedRulers = [...rulers].sort((a, b) => dateKey(a.date) - dateKey(b.date));
  const rulerRows = sortedRulers.map((r) => [
    rulerName(r),
    eu4CountryLink(r.tag, r.country_name),
    `${ckDate(r.date)} – ${r.reign_end ? ckDate(r.reign_end) : t('ongoing')}`,
  ]);

  root.append(
    article(
      name,
      {
        infobox: infobox(name, infoRows, { subtitle: t('sharedDynasty') }),
        lead,
      },
      section(
        'Crusader Kings III',
        leaders.length
          ? h('ul', null, leaders.map((l) => h('li', null, link('character', l))))
          : h('p', { class: 'muted' }, t('noLeader')),
      ),
      section(
        'Europa Universalis IV',
        rulerRows.length
          ? wikitable([t('colName'), t('colCountry'), t('colReign')], rulerRows)
          : h('p', { class: 'muted' }, t('noSovereign')),
      ),
    ),
  );
}
