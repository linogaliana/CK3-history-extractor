import '../eu4.css';
import { query, sqlId } from '../../core/db.js';
import { h, ckDate, article, section, subsection, infobox, loading } from '../../core/ui.js';
import { battleMap, peaceMap } from '../../core/battleMap.js';
import { DATE_KEY, columnsOf } from '../sql.js';
import { countryWithFlag, provinceLink } from '../links.js';
import { num, outcomeText, muted, TAGLINE } from '../format.js';
import { loadBattles, battlesTable } from '../shared.js';
import { makeT } from '../../core/i18n.js';

const t = makeT({
  fr: {
    notFound: 'Guerre introuvable',
    warFallback: 'Guerre {id}',
    battleFallback: 'Bataille',
    ongoing: 'en cours',
    ended: 'terminée',
    total: 'Total',
    noParticipant: 'Aucun participant.',
    attackers: 'Attaquants',
    defenders: 'Défenseurs',
    headAttacker: 'Attaquant',
    headDefender: 'Défenseur',
    headDates: 'Dates',
    headLosses: 'Pertes',
    start: 'Début',
    end: 'Fin',
    state: 'État',
    outcome: 'Issue',
    initialAttacker: 'Attaquant initial',
    initialDefender: 'Défenseur initial',
    casusBelli: 'Casus belli',
    warGoal: 'Objectif de guerre',
    noBattle: 'Aucune bataille enregistrée.',
    subtitle: 'Guerre',
    startedOn: ' a débuté le {date}.',
    map: 'Carte',
    participants: 'Participants',
    battles: 'Batailles',
    peaceTreaty: 'Traité de paix',
    colon: ' : ',
    generalPeace: 'Paix générale du {date}',
    separatePeace: 'Paix séparée du {date}',
    signers: 'Signataires',
    provinceCount: 'Provinces cédées',
    receives: ' reçoit de ',
    outsideNote: '(pays extérieur à la guerre : libération ou restitution)',
    noTerm: 'Aucune clause retrouvée.',
    peaceNote:
      "Reconstitué d'après les changements de propriétaire des provinces et les traités datés du jour de la paix. " +
      'Or, humiliation, conversion et autres clauses sans trace dans la sauvegarde n’apparaissent pas ; les traités expirés non plus.',
    relDependency: ' devient suzerain de ',
    relReparations: ' paie des réparations de guerre à ',
    relColonial: ' cède une région coloniale à ',
    relTradePower: ' transfère sa puissance commerciale à ',
    annulBetween: 'Traités annulés entre ',
    annulAnd: ' et ',
    relOther: 'Clause « {relation} » : ',
  },
  en: {
    notFound: 'War not found',
    warFallback: 'War {id}',
    battleFallback: 'Battle',
    ongoing: 'ongoing',
    ended: 'ended',
    total: 'Total',
    noParticipant: 'No participant.',
    attackers: 'Attackers',
    defenders: 'Defenders',
    headAttacker: 'Attacker',
    headDefender: 'Defender',
    headDates: 'Dates',
    headLosses: 'Losses',
    start: 'Start',
    end: 'End',
    state: 'Status',
    outcome: 'Outcome',
    initialAttacker: 'Initial attacker',
    initialDefender: 'Initial defender',
    casusBelli: 'Casus belli',
    warGoal: 'War goal',
    noBattle: 'No battle recorded.',
    subtitle: 'War',
    startedOn: ' began on {date}.',
    map: 'Map',
    participants: 'Participants',
    battles: 'Battles',
    peaceTreaty: 'Peace treaty',
    colon: ': ',
    generalPeace: 'General peace of {date}',
    separatePeace: 'Separate peace of {date}',
    signers: 'Signers',
    provinceCount: 'Provinces ceded',
    receives: ' receives from ',
    outsideNote: '(country outside the war: release or return)',
    noTerm: 'No term found.',
    peaceNote:
      'Reconstructed from province ownership changes and from treaties dated on the day of the peace. ' +
      'Gold, humiliation, conversion and other terms with no trace in the save file do not appear; expired treaties do not either.',
    relDependency: ' becomes overlord of ',
    relReparations: ' pays war reparations to ',
    relColonial: ' concedes a colonial region to ',
    relTradePower: ' transfers trade power to ',
    annulBetween: 'Treaties annulled between ',
    annulAnd: ' and ',
    relOther: 'Term "{relation}": ',
  },
});

// Optional columns of eu4_wars (added by newer extractions); selected only when present.
const OPTIONAL_WAR_COLUMNS = ['casus_belli_name', 'war_goal_name'];
// Highlight of the battles-table row chosen on the map.
const FLASH_COLOR = '#fef6e7';
const FLASH_MS = 1500;
// Loss bars: the largest value of either side fills BAR_MAX_PX.
const BAR_MAX_PX = 120;
const BAR_CLASS = { attacker: 'eu4-part-bar-attacker', defender: 'eu4-part-bar-defender' };

function participants(id) {
  return query(
    `SELECT p.tag, p.side, p.joined, p."left" AS left_date, p.losses, c.name AS country_name, c.map_color ` +
      `FROM eu4_war_participants p LEFT JOIN eu4_countries c ON c.tag = p.tag ` +
      `WHERE p.war_id = ${id} ` +
      `ORDER BY ${DATE_KEY('p.joined')} NULLS LAST, p.tag`,
  );
}

// Losses as a non-negative number (unknown counts as 0).
function lossesOf(p) {
  const n = Number(p.losses);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Sorted by losses, descending; the original side leader comes first.
function sortSide(list, originalTag) {
  return [...list].sort(
    (a, b) => Number(b.tag === originalTag) - Number(a.tag === originalTag) || lossesOf(b) - lossesOf(a),
  );
}

// Loss bar of a participant; no node when the losses are zero.
function lossBar(losses, maxLosses, side) {
  if (losses <= 0 || maxLosses <= 0) return null;
  const width = Math.max(1, Math.round((losses / maxLosses) * BAR_MAX_PX));
  return h('div', { class: `eu4-part-bar ${BAR_CLASS[side]}`, style: `width: ${width}px`, title: num(losses) });
}

// The four cells of one participant: country, dates, losses and bar. Empty cells when there is no participant.
function sideCells(p, side, war, maxLosses) {
  if (!p) return [h('td'), h('td'), h('td'), h('td')];
  const end = p.left_date ? ckDate(p.left_date) : war.active ? t('ongoing') : '';
  const losses = lossesOf(p);
  return [
    h('td', null, countryWithFlag(p.tag, p.country_name, p.map_color)),
    h('td', null, h('em', null, end ? `${ckDate(p.joined)} – ${end}` : ckDate(p.joined))),
    h('td', { class: 'eu4-num' }, num(p.losses)),
    h('td', { class: 'eu4-part-bar-cell' }, lossBar(losses, maxLosses, side)),
  ];
}

// Totals row of one side: label and summed losses, no bar.
function totalCells(list) {
  const total = list.reduce((sum, p) => sum + lossesOf(p), 0);
  return [
    h('td', { class: 'eu4-part-total' }, t('total')),
    h('td'),
    h('td', { class: 'eu4-num eu4-part-total' }, num(total)),
    h('td'),
  ];
}

// One table for both sides: row i shows attacker i and defender i.
function participantsTable(war, parts) {
  if (!parts.length) return muted(t('noParticipant'));
  const attackers = sortSide(
    parts.filter((p) => p.side === 'attacker'),
    war.original_attacker,
  );
  const defenders = sortSide(
    parts.filter((p) => p.side === 'defender'),
    war.original_defender,
  );
  // One scale for both sides, so that the bars can be compared.
  const maxLosses = Math.max(0, ...parts.map(lossesOf));

  const rows = [];
  const count = Math.max(attackers.length, defenders.length);
  for (let i = 0; i < count; i++) {
    const attackerCells = sideCells(attackers[i], 'attacker', war, maxLosses);
    const defenderCells = sideCells(defenders[i], 'defender', war, maxLosses);
    defenderCells[0].classList.add('eu4-side-start');
    rows.push(h('tr', null, attackerCells, defenderCells));
  }

  const attackerTotal = totalCells(attackers);
  const defenderTotal = totalCells(defenders);
  defenderTotal[0].classList.add('eu4-side-start');

  return h(
    'div',
    { class: 'eu4-participants' },
    h(
      'table',
      { class: 'wikitable eu4-participants-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { colspan: 4, scope: 'colgroup' }, t('attackers')),
          h('th', { colspan: 4, scope: 'colgroup', class: 'eu4-side-start' }, t('defenders')),
        ),
        h(
          'tr',
          null,
          [t('headAttacker'), t('headDates'), t('headLosses'), ''].map((text, i) => headCell(text, i === 2)),
          [t('headDefender'), t('headDates'), t('headLosses'), ''].map((text, i) => headCell(text, i === 2, i === 0)),
        ),
      ),
      h('tbody', null, rows),
      h('tfoot', null, h('tr', null, attackerTotal, defenderTotal)),
    ),
  );
}

// Column header cell; numeric columns are right-aligned, the first defender column starts the right half.
function headCell(text, numeric = false, start = false) {
  const classes = [numeric ? 'eu4-num' : null, start ? 'eu4-side-start' : null].filter(Boolean).join(' ');
  return h('th', { scope: 'col', class: classes || null }, text);
}

// Sum of the two sides' losses, null when both are unknown.
function totalLosses(attacker, defender) {
  const known = [attacker, defender].filter((v) => v !== null && v !== undefined).map(Number);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

// Battle map input: one entry per battle, in the same order as the battles table rows.
function mapBattles(rows) {
  return rows.map((b) => ({
    location: b.location,
    label: b.name || b.province_name || t('battleFallback'),
    date: b.date,
    attackerWon: b.attacker_won === true ? true : b.attacker_won === false ? false : null,
    losses: totalLosses(b.attacker_losses, b.defender_losses),
  }));
}

// Whether the extraction has the optional war peace terms table (older extractions do not).
async function hasPeaceTerms() {
  try {
    return (await columnsOf('eu4_war_peace_terms')).size > 0;
  } catch {
    return false;
  }
}

// Peace terms of the war with the names and colours of the countries and provinces they refer to.
function peaceTerms(id) {
  return query(
    `SELECT t.*, p.name AS province_name, c1.name AS first_name, c1.map_color AS first_color, ` +
      `c2.name AS second_name, c2.map_color AS second_color ` +
      `FROM eu4_war_peace_terms t ` +
      `LEFT JOIN eu4_provinces p ON p.id = t.province_id ` +
      `LEFT JOIN eu4_countries c1 ON c1.tag = t.first_tag ` +
      `LEFT JOIN eu4_countries c2 ON c2.tag = t.second_tag ` +
      `WHERE t.war_id = ${id}`,
  );
}

// Compares two "Y.M.D" dates numerically (text order is wrong for them).
function compareDates(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] - y[i];
  }
  return 0;
}

// Dates of the peaces: the departure dates of the participants, plus the end date of the war.
function peaceDates(w, parts) {
  const dates = new Set(parts.map((p) => p.left_date).filter(Boolean));
  if (w.end_date) dates.add(w.end_date);
  return [...dates].sort(compareDates);
}

// Joins nodes with a separator node or text.
function joinNodes(nodes, sep = ', ') {
  return nodes.flatMap((n, i) => (i ? [sep, n] : [n]));
}

// Groups the province rows by previous owner, new owner and whether the receiver took part in the war.
function cessionGroups(rows) {
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.first_tag}|${r.second_tag}|${r.to_participant}`;
    if (!groups.has(key)) groups.set(key, { ...r, provinces: [] });
    groups.get(key).provinces.push(r);
  }
  return [...groups.values()];
}

// "{second} receives from {first}: provinces", with a note when the receiver was not in the war.
function cessionItem(g) {
  const provinces = joinNodes(g.provinces.map((p) => provinceLink(p.province_id, p.province_name)));
  const note = g.to_participant === false ? h('span', { class: 'muted' }, ` ${t('outsideNote')}`) : null;
  return h(
    'li',
    null,
    countryWithFlag(g.second_tag, g.second_name, g.second_color),
    t('receives'),
    countryWithFlag(g.first_tag, g.first_name, g.first_color),
    t('colon'),
    provinces,
    note,
  );
}

// Sentence of one diplomacy term, phrased per relation; unknown relations show the raw key.
function diplomacyNodes(r) {
  const first = countryWithFlag(r.first_tag, r.first_name, r.first_color);
  const second = countryWithFlag(r.second_tag, r.second_name, r.second_color);
  switch (r.relation) {
    case 'dependency': {
      const subject = r.subject_type_name || r.subject_type;
      return [first, t('relDependency'), second, subject ? ` (${subject})` : ''];
    }
    case 'war_reparations':
      return [first, t('relReparations'), second];
    case 'concede_colonial_region':
      return [first, t('relColonial'), second];
    case 'transfer_trade_power':
      return [first, t('relTradePower'), second];
    case 'annul_treaties':
      return [t('annulBetween'), first, t('annulAnd'), second];
    default:
      return [t('relOther', { relation: r.relation ?? '—' }), first, ' – ', second];
  }
}

// One peace: its heading, the signers, the outcome and the terms dated on that day.
function peaceBlock(w, parts, terms, date) {
  const general = date === w.end_date;
  const title = general ? t('generalPeace', { date: ckDate(date) }) : t('separatePeace', { date: ckDate(date) });
  const signers = parts.filter((p) => p.left_date === date);
  const dayTerms = terms.filter((r) => r.date === date);
  const cessions = cessionGroups(dayTerms.filter((r) => r.kind === 'province')).map(cessionItem);
  const diplomacy = dayTerms.filter((r) => r.kind === 'diplomacy').map((r) => h('li', null, diplomacyNodes(r)));
  const outcome = general ? outcomeText(w.outcome) : null;
  const items = [...cessions, ...diplomacy];

  return subsection(
    title,
    signers.length
      ? h(
          'p',
          null,
          h('span', { class: 'muted' }, `${t('signers')}${t('colon')}`),
          joinNodes(signers.map((p) => countryWithFlag(p.tag, p.country_name, p.map_color)), ' '),
        )
      : null,
    outcome ? h('p', null, `${t('outcome')}${t('colon')}${outcome}`) : null,
    items.length ? h('ul', null, items) : muted(t('noTerm')),
  );
}

// The peace treaty section: one block per peace date, then the note on what the save can show.
function peaceSection(w, parts, terms) {
  const blocks = peaceDates(w, parts).map((date) => peaceBlock(w, parts, terms, date));
  return h('div', { class: 'eu4-peace' }, blocks, muted(t('peaceNote')));
}

export async function render(container, params) {
  const sid = sqlId(params.id);
  const warColumns = await columnsOf('eu4_wars');
  const optional = OPTIONAL_WAR_COLUMNS.filter((c) => warColumns.has(c))
    .map((c) => `, w.${c}`)
    .join('');
  const [w] = await query(
    `SELECT w.id, w.name, w.active, w.start_date, w.end_date, w.outcome, w.casus_belli, w.war_goal${optional}, ` +
      `w.original_attacker, w.original_defender, oa.name AS attacker_name, od.name AS defender_name, oa.map_color AS attacker_map_color, od.map_color AS defender_map_color ` +
      `FROM eu4_wars w ` +
      `LEFT JOIN eu4_countries oa ON oa.tag = w.original_attacker ` +
      `LEFT JOIN eu4_countries od ON od.tag = w.original_defender ` +
      `WHERE w.id = ${sid}`,
  );
  if (!w) throw new Error(t('notFound'));

  // Peace terms only exist for ended wars, and only when the extraction has the optional table.
  const showPeace = !w.active && (await hasPeaceTerms());
  const [parts, battles, terms] = await Promise.all([
    participants(sid),
    loadBattles(`b.war_id = ${sid}`),
    showPeace ? peaceTerms(sid) : [],
  ]);

  const name = w.name || t('warFallback', { id: w.id });
  document.title = `${name} — Chronique`;

  // Casus belli and war goal: localised names when the extractor provides them, else the raw identifiers.
  const casusBelli = w.casus_belli_name || (w.casus_belli ? h('code', null, w.casus_belli) : null);
  const warGoal = w.war_goal_name || (w.war_goal ? h('code', null, w.war_goal) : null);
  const provinceCount = showPeace ? num(terms.filter((r) => r.kind === 'province').length) : null;

  const infoRows = [
    [t('start'), ckDate(w.start_date)],
    [t('end'), w.end_date ? ckDate(w.end_date) : null],
    [t('state'), w.active ? t('ongoing') : t('ended')],
    [t('outcome'), outcomeText(w.outcome)],
    [t('provinceCount'), provinceCount],
    [t('initialAttacker'), countryWithFlag(w.original_attacker, w.attacker_name, w.attacker_map_color)],
    [t('initialDefender'), countryWithFlag(w.original_defender, w.defender_name, w.defender_map_color)],
    [t('casusBelli'), casusBelli],
    [t('warGoal'), warGoal],
  ];

  const attackers = parts.filter((p) => p.side === 'attacker');
  const defenders = parts.filter((p) => p.side === 'defender');

  // The battles table; its rows carry data-index (the position of the battle in the list).
  const battlesNode = battles.length ? battlesTable(battles, 'war') : muted(t('noBattle'));
  if (battles.length) {
    battlesNode.querySelectorAll('tbody tr').forEach((tr, i) => {
      tr.dataset.index = String(i);
    });
  }

  // Province transfers of the peace: one entry per province that changed hands.
  const transfers = showPeace
    ? terms
        .filter((r) => r.kind === 'province' && r.province_id !== null && r.province_id !== undefined)
        .map((r) => ({
          province: r.province_id,
          toTag: r.second_tag,
          toName: r.second_name || r.second_tag,
          toColor: r.second_color ?? null,
          fromName: r.first_name || r.first_tag,
          date: r.date,
        }))
    : [];

  // The map section: the battle map and the peace map, one at a time. Each map is built on its first display and kept.
  // The loading placeholder shows until the figure is ready. A click on a battle on the battle map scrolls to its row
  // and highlights it (the event bubbles to the slot).
  const body = h('div', { class: 'war-map-body' }, loading());
  const sides = {
    attackers: new Set(attackers.map((p) => p.tag)),
    defenders: new Set(defenders.map((p) => p.tag)),
  };
  const builders = {
    battles: () => battleMap('eu4', mapBattles(battles), sides),
    peace: () => peaceMap('eu4', transfers),
  };
  const labels = { battles: t('battles'), peace: t('peaceTreaty') };
  const available = [battles.length ? 'battles' : null, transfers.length ? 'peace' : null].filter(Boolean);
  const built = new Map();
  const tabButtons = new Map();
  let active = null;
  const showMap = (name) => {
    active = name;
    for (const [key, button] of tabButtons) button.setAttribute('aria-selected', String(key === name));
    if (!built.has(name)) built.set(name, builders[name]());
    built.get(name).then((node) => {
      if (active === name) body.replaceChildren(node);
    });
  };
  // The switch only when both maps are available.
  const tabs =
    available.length > 1
      ? h(
          'div',
          { class: 'map-tabs', role: 'tablist', 'aria-label': t('map') },
          available.map((name) => {
            const button = h(
              'button',
              { type: 'button', class: 'map-tab', role: 'tab', 'aria-selected': 'false', onclick: () => showMap(name) },
              labels[name],
            );
            tabButtons.set(name, button);
            return button;
          }),
        )
      : null;
  const mapSlot = h('div', { class: 'war-battle-map' }, tabs, body);
  mapSlot.addEventListener('battle-select', (event) => {
    const row = battlesNode.querySelector(`tbody tr[data-index="${Number(event.detail)}"]`);
    if (!row) return;
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.style.background = FLASH_COLOR;
    setTimeout(() => {
      row.style.background = '';
    }, FLASH_MS);
  });
  if (available.length) showMap(available[0]);

  container.append(
    article(
      name,
      {
        tagline: TAGLINE,
        infobox: infobox(name, infoRows, { subtitle: t('subtitle') }),
        lead: h('p', null, h('b', null, name), w.start_date ? t('startedOn', { date: ckDate(w.start_date) }) : '.'),
      },
      available.length ? section(t('map'), mapSlot) : null,
      showPeace ? section(t('peaceTreaty'), peaceSection(w, parts, terms)) : null,
      section(t('participants'), participantsTable(w, parts)),
      section(t('battles'), battlesNode),
    ),
  );
}
