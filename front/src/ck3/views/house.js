import './titles.css';
import { query, sqlId } from '../../core/db.js';
import { h, link, ckDate, ckYear, parseJson, article, section, infobox, wikitable, chips } from '../../core/ui.js';
import { makeT, fmtNum } from '../../core/i18n.js';
import { coatOfArms } from '../coa.js';
import { dynastyForCk3House, dynastyLink } from '../../core/world.js';
import { commonLine, communeLine } from '../common.js';

const t = makeT({
  fr: {
    'error.notFound': 'Maison introuvable',
    'pageTitle': 'Maison {name} — Chronique',
    'hatnote': 'Article détaillé : ',
    'lead.prefix': 'La ',
    'lead.label': 'maison {name}',
    'lead.branch': ' est une branche de la dynastie ',
    'lead.house': ' est une maison',
    'lead.founded': ' fondée le {date}',
    'commune.eu4': 'cette maison se poursuit dans Europa Universalis IV.',
    'lead.members': ' Elle compte {count}.',
    'count.member.one': '{n} membre',
    'count.member.many': '{n} membres',
    'count.house.one': '{n} maison',
    'count.house.many': '{n} maisons',
    'info.dynasty': 'Dynastie',
    'info.founded': 'Fondation',
    'info.motto': 'Devise',
    'info.currentHead': 'Chef actuel',
    'info.members': 'Membres',
    'info.prestige': 'Prestige',
    'info.totalPrestige': 'Prestige total',
    'info.perks': 'Héritages',
    'info.subtitle': 'Maison',
    'perk.level': '{name} (niveau {level})',
    'section.heads': 'Chefs de la maison',
    'section.members': 'Membres',
    'table.no': 'N°',
    'table.head': 'Chef',
    'table.birth': 'Naissance',
    'table.death': 'Mort',
    'table.nick': 'Surnom',
    'table.name': 'Nom',
    'table.titles': 'Titres',
    'empty.heads': 'Aucun chef connu.',
    'empty.members': 'Aucun membre connu.',
  },
  en: {
    'error.notFound': 'House not found',
    'pageTitle': 'House {name} — Chronicle',
    'hatnote': 'Main article: ',
    'lead.prefix': 'The ',
    'lead.label': 'House of {name}',
    'lead.branch': ' is a branch of the dynasty ',
    'lead.house': ' is a house',
    'lead.founded': ' founded on {date}',
    'commune.eu4': 'this house continues in Europa Universalis IV.',
    'lead.members': ' It has {count}.',
    'count.member.one': '{n} member',
    'count.member.many': '{n} members',
    'count.house.one': '{n} house',
    'count.house.many': '{n} houses',
    'info.dynasty': 'Dynasty',
    'info.founded': 'Founded',
    'info.motto': 'Motto',
    'info.currentHead': 'Current head',
    'info.members': 'Members',
    'info.prestige': 'Prestige',
    'info.totalPrestige': 'Total prestige',
    'info.perks': 'Perks',
    'info.subtitle': 'House',
    'perk.level': '{name} (level {level})',
    'section.heads': 'Heads of the house',
    'section.members': 'Members',
    'table.no': 'No.',
    'table.head': 'Head',
    'table.birth': 'Born',
    'table.death': 'Died',
    'table.nick': 'Nickname',
    'table.name': 'Name',
    'table.titles': 'Titles',
    'empty.heads': 'No known heads.',
    'empty.members': 'No known members.',
  },
});

// Formats a number for the current locale; null or non-numeric shows a dash.
function num(v) {
  return fmtNum(v == null ? null : Math.round(Number(v)));
}

function yearOr(s, fallback) {
  const y = ckYear(s);
  return y === null ? fallback : y;
}

// Pluralised count, e.g. "3 members" / "1 house"; kind is 'member' or 'house'.
function countText(n, kind) {
  const key = Number(n) === 1 ? 'one' : 'many';
  return t(`count.${kind}.${key}`, { n: num(n) });
}

export async function render(root, params) {
  const sid = sqlId(params.id);
  const rows = await query(`SELECT * FROM houses WHERE id = ${sid}`);
  const d = rows[0];
  if (!d) throw new Error(t('error.notFound'));
  document.title = t('pageTitle', { name: d.name });

  const leaders = (Array.isArray(d.leaders) ? d.leaders : []).filter((l) => l && l.id != null);
  const leaderIds = leaders.map((l) => l.id);

  const commune = await commonLine(dynastyForCk3House(d.id), (id) =>
    communeLine(dynastyLink(id, d.name), t('commune.eu4')),
  );

  const [leaderRows, members] = await Promise.all([
    leaderIds.length
      ? query(`SELECT id, birth, date, nick FROM characters WHERE id IN (${leaderIds.map((x) => sqlId(x)).join(', ')})`)
      : Promise.resolve([]),
    query(
      `SELECT id, name, nick, birth, date, titles FROM characters WHERE house.id = ${sid} ORDER BY len(titles) DESC, birth LIMIT 40`,
    ),
  ]);

  const hasParent = !!(d.parent && d.parent.id != null);
  const hasM = d.members != null && Number.isFinite(Number(d.members));

  const leaderById = new Map(leaderRows.map((r) => [r.id, r]));
  const living = leaders.filter((l) => !(leaderById.get(l.id) || {}).date);
  const currentLeader = living.length ? living[living.length - 1] : leaders[leaders.length - 1];

  const perks = parseJson(d.perks);
  const perkItems = (Array.isArray(perks) ? perks : [])
    .filter((p) => Array.isArray(p))
    .map(([name, level]) => t('perk.level', { name, level }));

  const hatnote = hasParent ? h('div', { class: 'hatnote' }, t('hatnote'), link('dynasty', d.parent)) : null;
  const leadNode = h(
    'p',
    null,
    t('lead.prefix'),
    h('b', null, t('lead.label', { name: d.name })),
    ...(hasParent ? [t('lead.branch'), link('dynasty', d.parent)] : [t('lead.house')]),
    d.found_date ? t('lead.founded', { date: ckDate(d.found_date) }) : null,
    '.',
    hasM ? t('lead.members', { count: countText(d.members, 'member') }) : null,
  );

  const infoRows = [
    [t('info.dynasty'), hasParent ? link('dynasty', d.parent) : null],
    [t('info.founded'), d.found_date ? ckDate(d.found_date) : null],
    [t('info.motto'), d.motto ? h('em', null, d.motto) : null],
    [t('info.currentHead'), currentLeader ? link('character', currentLeader) : null],
    [t('info.members'), hasM ? num(d.members) : null],
    [t('info.prestige'), d.prestige != null ? num(d.prestige) : null],
    [t('info.totalPrestige'), d.prestige_tot != null ? num(d.prestige_tot) : null],
    [t('info.perks'), perkItems.length ? chips(perkItems) : null],
  ];

  const leaderRowsTable = leaders.map((l, i) => {
    const r = leaderById.get(l.id) || {};
    return [
      String(i + 1),
      link('character', l),
      yearOr(r.birth, '—'),
      r.date ? yearOr(r.date, '—') : '—',
      r.nick || '—',
    ];
  });

  const memberRows = members.map((m) => [
    link('character', m),
    m.nick || '—',
    yearOr(m.birth, '—'),
    m.date ? yearOr(m.date, '—') : '—',
    Array.isArray(m.titles) ? m.titles.length : 0,
  ]);

  root.append(
    article(
      d.name,
      {
        infobox: infobox(d.name, infoRows, {
          subtitle: t('info.subtitle'),
          image: coatOfArms(d.coat_of_arms_id, { size: 160 }),
        }),
        lead: [hatnote, commune, leadNode],
      },
      section(
        t('section.heads'),
        leaders.length
          ? wikitable([t('table.no'), t('table.head'), t('table.birth'), t('table.death'), t('table.nick')], leaderRowsTable)
          : h('p', { class: 'muted' }, t('empty.heads')),
      ),
      section(
        t('section.members'),
        members.length
          ? wikitable([t('table.name'), t('table.nick'), t('table.birth'), t('table.death'), t('table.titles')], memberRows)
          : h('p', { class: 'muted' }, t('empty.members')),
      ),
    ),
  );
}
