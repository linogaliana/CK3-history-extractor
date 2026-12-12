import './titles.css';
import { query, sqlId } from '../../core/db.js';
import { h, link, plainLink, ckDate, ckYear, parseJson, article, section, infobox, wikitable, chips } from '../../core/ui.js';
import { makeT, fmtNum } from '../../core/i18n.js';
import { coatOfArms } from '../coa.js';
import { dynastyForCk3Dynasty, dynastyLink } from '../../core/world.js';
import { commonLine, communeLine } from '../common.js';

const t = makeT({
  fr: {
    'error.notFound': 'Dynastie introuvable',
    'pageTitle': '{name} — Chronique',
    'commune.eu4': 'cette dynastie se poursuit dans Europa Universalis IV.',
    'lead.prefix': 'La ',
    'lead.label': 'dynastie {name}',
    'lead.isDynasty': ' est une dynastie',
    'lead.founded': ' fondée le {date}',
    'count.both': 'Elle compte {members} répartis en {houses}.',
    'count.only': 'Elle compte {count}.',
    'count.member.one': '{n} membre',
    'count.member.many': '{n} membres',
    'count.house.one': '{n} maison',
    'count.house.many': '{n} maisons',
    'info.founded': 'Fondation',
    'info.motto': 'Devise',
    'info.currentHead': 'Chef actuel',
    'info.members': 'Membres',
    'info.houses': 'Maisons',
    'info.prestige': 'Prestige',
    'info.totalPrestige': 'Prestige total',
    'info.perks': 'Héritages',
    'info.subtitle': 'Dynastie',
    'perk.level': '{name} (niveau {level})',
    'link.tree': 'Voir l’arbre généalogique de la dynastie',
    'section.heads': 'Chefs de la dynastie',
    'section.houses': 'Maisons',
    'section.members': 'Membres',
    'table.no': 'N°',
    'table.head': 'Chef',
    'table.birth': 'Naissance',
    'table.death': 'Mort',
    'table.nick': 'Surnom',
    'table.name': 'Nom',
    'table.titles': 'Titres',
    'table.house': 'Maison',
    'empty.heads': 'Aucun chef connu.',
    'empty.houses': 'Aucune.',
    'empty.members': 'Aucun membre connu.',
  },
  en: {
    'error.notFound': 'Dynasty not found',
    'pageTitle': '{name} — Chronicle',
    'commune.eu4': 'this dynasty continues in Europa Universalis IV.',
    'lead.prefix': 'The ',
    'lead.label': '{name} dynasty',
    'lead.isDynasty': ' is a dynasty',
    'lead.founded': ' founded on {date}',
    'count.both': 'It has {members}, divided into {houses}.',
    'count.only': 'It has {count}.',
    'count.member.one': '{n} member',
    'count.member.many': '{n} members',
    'count.house.one': '{n} house',
    'count.house.many': '{n} houses',
    'info.founded': 'Founded',
    'info.motto': 'Motto',
    'info.currentHead': 'Current head',
    'info.members': 'Members',
    'info.houses': 'Houses',
    'info.prestige': 'Prestige',
    'info.totalPrestige': 'Total prestige',
    'info.perks': 'Perks',
    'info.subtitle': 'Dynasty',
    'perk.level': '{name} (level {level})',
    'link.tree': 'View the family tree of the dynasty',
    'section.heads': 'Heads of the dynasty',
    'section.houses': 'Houses',
    'section.members': 'Members',
    'table.no': 'No.',
    'table.head': 'Head',
    'table.birth': 'Born',
    'table.death': 'Died',
    'table.nick': 'Nickname',
    'table.name': 'Name',
    'table.titles': 'Titles',
    'table.house': 'House',
    'empty.heads': 'No known heads.',
    'empty.houses': 'None.',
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
  const rows = await query(`SELECT * FROM dynasties WHERE id = ${sid}`);
  const d = rows[0];
  if (!d) throw new Error(t('error.notFound'));
  document.title = t('pageTitle', { name: d.name });

  const leaders = (Array.isArray(d.leaders) ? d.leaders : []).filter((l) => l && l.id != null);
  const leaderIds = leaders.map((l) => l.id);

  const commune = await commonLine(dynastyForCk3Dynasty(d.id), (id) =>
    communeLine(dynastyLink(id, d.name), t('commune.eu4')),
  );

  const [houses, leaderRows, members] = await Promise.all([
    query(
      `SELECT id, name, members, found_date, coat_of_arms_id FROM houses WHERE parent.id = ${sid} ORDER BY members DESC`,
    ),
    leaderIds.length
      ? query(`SELECT id, birth, date, nick FROM characters WHERE id IN (${leaderIds.map((x) => sqlId(x)).join(', ')})`)
      : Promise.resolve([]),
    query(
      `SELECT id, name, nick, birth, date, titles, house FROM characters WHERE house.id IN (SELECT id FROM houses WHERE parent.id = ${sid}) ORDER BY len(titles) DESC, birth LIMIT 40`,
    ),
  ]);

  const leaderById = new Map(leaderRows.map((r) => [r.id, r]));
  const living = leaders.filter((l) => !(leaderById.get(l.id) || {}).date);
  const currentLeader = living.length ? living[living.length - 1] : leaders[leaders.length - 1];

  const hasM = d.members != null && Number.isFinite(Number(d.members));
  const hasH = d.houses != null && Number.isFinite(Number(d.houses));

  const perks = parseJson(d.perks);
  const perkItems = (Array.isArray(perks) ? perks : [])
    .filter((p) => Array.isArray(p))
    .map(([name, level]) => t('perk.level', { name, level }));

  let count = null;
  if (hasM && hasH) {
    count = t('count.both', { members: countText(d.members, 'member'), houses: countText(d.houses, 'house') });
  } else if (hasM) {
    count = t('count.only', { count: countText(d.members, 'member') });
  } else if (hasH) {
    count = t('count.only', { count: countText(d.houses, 'house') });
  }

  const leadNode = h(
    'p',
    null,
    t('lead.prefix'),
    h('b', null, t('lead.label', { name: d.name })),
    t('lead.isDynasty'),
    d.found_date ? t('lead.founded', { date: ckDate(d.found_date) }) : null,
    '.',
    count ? ` ${count}` : null,
  );

  const infoRows = [
    [t('info.founded'), d.found_date ? ckDate(d.found_date) : null],
    [t('info.motto'), d.motto ? h('em', null, d.motto) : null],
    [t('info.currentHead'), currentLeader ? link('character', currentLeader) : null],
    [t('info.members'), hasM ? num(d.members) : null],
    [t('info.houses'), hasH ? num(d.houses) : null],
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
    link('house', m.house),
  ]);

  root.append(
    article(
      d.name,
      {
        infobox: infobox(d.name, infoRows, {
          subtitle: t('info.subtitle'),
          image: coatOfArms(d.coat_of_arms_id, { size: 160 }),
        }),
        lead: h(
          'div',
          null,
          commune,
          leadNode,
          h('p', null, h('a', { href: `#/dynasty/${d.id}/tree` }, t('link.tree'))),
        ),
      },
      section(
        t('section.heads'),
        leaders.length
          ? wikitable([t('table.no'), t('table.head'), t('table.birth'), t('table.death'), t('table.nick')], leaderRowsTable)
          : h('p', { class: 'muted' }, t('empty.heads')),
      ),
      section(
        t('section.houses'),
        houses.length
          ? h(
              'ul',
              { class: 'columns' },
              houses.map((m) => {
                const small = coatOfArms(m.coat_of_arms_id, { size: 20 });
                if (small) small.classList.add('coa-small');
                return h(
                  'li',
                  null,
                  small,
                  plainLink('house', m),
                  m.members != null ? h('span', { class: 'muted' }, ` — ${countText(m.members, 'member')}`) : null,
                );
              }),
            )
          : h('p', { class: 'muted' }, t('empty.houses')),
      ),
      section(
        t('section.members'),
        members.length
          ? wikitable([t('table.name'), t('table.nick'), t('table.birth'), t('table.death'), t('table.titles'), t('table.house')], memberRows)
          : h('p', { class: 'muted' }, t('empty.members')),
      ),
    ),
  );
}
