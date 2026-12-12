// EU4 chronicle of the player's country: reigns, timeline and per-reign provinces, wars and battles.
// Modelled on the CK3 dynasty chronicle. All queries run once; the split per reign is done in JS.
import '../eu4.css';
import '../../ck3/views/chronicle.css';
import { query, sqlString } from '../../core/db.js';
import { h, ckDate, ckYear, article, section, subsection } from '../../core/ui.js';
import { filterTable } from '../../core/filterTable.js';
import { frise } from '../../ck3/views/chronicleFrise.js';
import { DATE_KEY } from '../sql.js';
import { countryWithFlag, provinceLink } from '../links.js';
import { num, muted, endText, SIDE_LABEL, TAGLINE } from '../format.js';
import { loadRulers, rulerName } from '../shared.js';

const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;
// Years between two samples of the realm size on the timeline.
const REALM_SAMPLE_STEP = 5;
// Key of an ownership entry without date (owner at game start): before every dated entry.
const NO_DATE = -Infinity;
const OUTCOME_CLASS = { Victoire: 'outcome-won', 'Défaite': 'outcome-lost', 'En cours': 'outcome-ongoing' };
const OUTCOMES = ['Victoire', 'Défaite', 'Paix blanche', 'En cours', 'Inconnue'];
const DEV_BANDS = [
  { value: '≥ 20', min: 20 },
  { value: '10 – 19', min: 10 },
  { value: '< 10', min: -Infinity },
];

// Sortable integer key for a "Y.M.D" date (null when unparseable).
function dateKey(s) {
  const m = DATE_RE.exec(String(s ?? '').trim());
  if (!m) return null;
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
}

// Fractional year for placing marks on the timeline (null when unparseable).
function yearPosition(s) {
  const m = DATE_RE.exec(String(s ?? '').trim());
  if (!m) return null;
  return Number(m[1]) + (Number(m[2]) - 1) / 12;
}

// Sort key that puts unknown dates last.
function keyOrMax(key) {
  return key ?? Number.MAX_SAFE_INTEGER;
}

function years(n) {
  return n === 1 ? '1 an' : `${n} ans`;
}

// Reign covers [start, end): end is the next ruler's start, or the reign_end, or the game date.
function inReign(reign, key) {
  if (key === null || reign.startKey === null) return false;
  return key >= reign.startKey && key < reign.endKey;
}

// Reigns of the player's monarchs, in date order. A zero-length regency (reign_end equal to its date) is skipped.
// A reign ends at the next ruler's start; the last one ends at its reign_end, or at the game date while it lasts.
function buildReigns(rulers, gameKey, gameYear) {
  const kept = rulers.filter((r) => !(r.reign_end && r.reign_end === r.date));
  return kept.map((ruler, index) => {
    const next = kept[index + 1] ?? null;
    return {
      ruler,
      isCurrent: next === null && !ruler.reign_end,
      startKey: dateKey(ruler.date),
      startYear: ckYear(ruler.date),
      endKey: next ? dateKey(next.date) : (dateKey(ruler.reign_end) ?? gameKey),
      endYear: next ? ckYear(next.date) : (ckYear(ruler.reign_end) ?? gameYear),
    };
  });
}

// Ownership history of each province the player ever owned: [{ key, date, owner }] in date order.
// The query already sorts the entries, nulls first.
function historiesOf(ownerRows) {
  const byProvince = new Map();
  for (const row of ownerRows) {
    const id = Number(row.province_id);
    if (!byProvince.has(id)) byProvince.set(id, []);
    byProvince.get(id).push({
      key: dateKey(row.date) ?? NO_DATE,
      date: row.date ?? null,
      owner: row.owner,
    });
  }
  return byProvince;
}

// Gains and losses of the player's provinces. The owner at game start (null date) is not an event.
function provinceEvents(histories, tag) {
  const events = [];
  for (const [provinceId, hist] of histories) {
    for (let i = 0; i < hist.length; i++) {
      const cur = hist[i];
      if (cur.date === null) continue;
      const prevOwner = i > 0 ? hist[i - 1].owner : null;
      if (cur.owner === tag && prevOwner !== tag) {
        events.push({ provinceId, key: cur.key, date: cur.date, kind: 'Gagnée', other: prevOwner });
      } else if (cur.owner !== tag && prevOwner === tag) {
        events.push({ provinceId, key: cur.key, date: cur.date, kind: 'Perdue', other: cur.owner });
      }
    }
  }
  return events;
}

// Number of provinces owned by the player at a date key: each province's owner is the latest entry not after it.
function ownedAt(histories, tag, key) {
  let count = 0;
  for (const hist of histories.values()) {
    let owner = null;
    for (const entry of hist) {
      if (entry.key > key) break;
      owner = entry.owner;
    }
    if (owner === tag) count++;
  }
  return count;
}

// Realm size every REALM_SAMPLE_STEP years (owned at the end of each year).
function realmSizeSeries(histories, tag, firstYear, lastYear) {
  const series = [];
  for (let year = firstYear; year <= lastYear; year += REALM_SAMPLE_STEP) {
    series.push({ year, counties: ownedAt(histories, tag, year * 10000 + 9999) });
  }
  return series;
}

// Outcome of a war for the player: the raw wars.outcome is '1' (white peace), '2' (attackers won), '3' (defenders won).
function warOutcome(row, side) {
  const raw = row.outcome === null || row.outcome === undefined ? '' : String(row.outcome).trim();
  if (raw === '1') return 'Paix blanche';
  if (raw === '2') return side === 'attacker' ? 'Victoire' : 'Défaite';
  if (raw === '3') return side === 'attacker' ? 'Défaite' : 'Victoire';
  if (raw === '' && row.active) return 'En cours';
  return 'Inconnue';
}

// One entry per war of the player, at its first join. The main enemy is the original opponent of the player's side.
function warsOf(rows, countries) {
  const sorted = [...rows].sort((a, b) => keyOrMax(dateKey(a.joined ?? a.start_date)) - keyOrMax(dateKey(b.joined ?? b.start_date)));
  const byId = new Map();
  for (const row of sorted) {
    const id = Number(row.war_id);
    if (byId.has(id)) continue;
    const side = row.side;
    const enemyTag = (side === 'attacker' ? row.original_defender : row.original_attacker) ?? null;
    byId.set(id, {
      id,
      name: row.name,
      side,
      since: row.joined ?? row.start_date,
      start_date: row.start_date,
      end_date: row.end_date,
      active: row.active,
      outcome: warOutcome(row, side),
      enemyTag,
      enemy: enemyTag ? (countries.get(enemyTag) ?? null) : null,
    });
  }
  return [...byId.values()];
}

// Battles of the player, from its side. Outcome: the attacker_won flag read from the player's side.
function battlesOf(rows, tag) {
  return rows.map((row) => {
    const side = row.attacker_country === tag ? 'attacker' : 'defender';
    const enemyTag = (side === 'attacker' ? row.defender_country : row.attacker_country) ?? null;
    const won = row.attacker_won === null || row.attacker_won === undefined ? null : row.attacker_won === (side === 'attacker');
    return {
      date: row.date,
      name: row.name,
      location: row.location === null || row.location === undefined ? null : Number(row.location),
      enemyTag,
      outcome: won === null ? 'Inconnue' : won ? 'Victoire' : 'Défaite',
      ourLosses: side === 'attacker' ? row.attacker_losses : row.defender_losses,
      theirLosses: side === 'attacker' ? row.defender_losses : row.attacker_losses,
    };
  });
}

// Development of a province: base tax + base production + base manpower (current values).
function developmentOf(province) {
  if (!province) return null;
  return (Number(province.base_tax) || 0) + (Number(province.base_production) || 0) + (Number(province.base_manpower) || 0);
}

function devBand(dev) {
  if (dev === null) return '';
  return DEV_BANDS.find((band) => dev >= band.min).value;
}

// Country cell: flag and link, from the countries table.
function countryCell(tag, countries) {
  const c = tag ? countries.get(tag) : null;
  return countryWithFlag(tag, c?.name ?? null, c?.map_color ?? null);
}

function outcomeNode(outcome) {
  return h('span', { class: OUTCOME_CLASS[outcome] ?? 'muted' }, outcome);
}

function labelled(label, content) {
  return h('div', { class: 'chronicle-block' }, h('div', { class: 'chronicle-label' }, label), content);
}

function provincesBlock(events, ctx) {
  const rows = events.map((e) => {
    const province = ctx.provinces.get(e.provinceId) ?? null;
    const dev = developmentOf(province);
    return {
      cells: [
        ckDate(e.date),
        provinceLink(e.provinceId, province?.name ?? null),
        e.kind,
        countryCell(e.other, ctx.countries),
        num(dev),
      ],
      values: { kind: e.kind, dev: devBand(dev) },
    };
  });
  return labelled(
    'Provinces',
    h(
      'div',
      { class: 'chronicle-table' },
      filterTable({
        headers: ['Date', 'Province', 'Évènement', 'Pays', 'Développement'],
        rows,
        filters: [
          {
            key: 'kind',
            label: 'Évènement',
            options: [
              { value: 'Gagnée', label: 'Gagnée' },
              { value: 'Perdue', label: 'Perdue' },
            ],
          },
          { key: 'dev', label: 'Développement', options: DEV_BANDS.map((b) => ({ value: b.value, label: b.value })) },
        ],
        cap: 10,
        empty: muted('Aucune province gagnée ou perdue pendant ce règne.'),
      }),
    ),
  );
}

function warsBlock(wars, ctx) {
  const rows = wars.map((w) => ({
    cells: [
      ckDate(w.start_date),
      endText(w),
      warLinkCell(w),
      SIDE_LABEL[w.side] ?? '—',
      countryCell(w.enemyTag, ctx.countries),
      outcomeNode(w.outcome),
    ],
    values: { outcome: w.outcome, side: SIDE_LABEL[w.side] ?? '—' },
  }));
  return labelled(
    'Guerres',
    h(
      'div',
      { class: 'chronicle-table' },
      filterTable({
        headers: ['Début', 'Fin', 'Guerre', 'Camp', 'Adversaire principal', 'Issue'],
        rows,
        filters: [
          { key: 'outcome', label: 'Issue', options: OUTCOMES.map((o) => ({ value: o, label: o })) },
          {
            key: 'side',
            label: 'Camp',
            options: Object.values(SIDE_LABEL).map((s) => ({ value: s, label: s })),
          },
        ],
        cap: 10,
        empty: muted('Aucune guerre pendant ce règne.'),
      }),
    ),
  );
}

// War link to its page; the name falls back to the war id.
function warLinkCell(w) {
  return h('a', { class: 'ref ref-war', href: `#/eu4/war/${encodeURIComponent(w.id)}` }, w.name || `Guerre ${w.id}`);
}

function battlesBlock(battles, ctx) {
  const rows = battles.map((b) => ({
    cells: [
      ckDate(b.date),
      b.name || '—',
      provinceLink(b.location, ctx.provinces.get(b.location)?.name ?? null),
      countryCell(b.enemyTag, ctx.countries),
      `${num(b.ourLosses)} / ${num(b.theirLosses)}`,
      outcomeNode(b.outcome),
    ],
    values: { outcome: b.outcome },
  }));
  return labelled(
    'Batailles',
    h(
      'div',
      { class: 'chronicle-table' },
      filterTable({
        headers: ['Date', 'Bataille', 'Lieu', 'Adversaire', 'Pertes (nous / eux)', 'Issue'],
        rows,
        filters: [
          {
            key: 'outcome',
            label: 'Issue',
            options: [
              { value: 'Victoire', label: 'Victoire' },
              { value: 'Défaite', label: 'Défaite' },
            ],
          },
        ],
        cap: 10,
        empty: muted('Aucune bataille pendant ce règne.'),
      }),
    ),
  );
}

function reignSubsection(reign, data, counts, ctx) {
  const { ruler } = reign;
  const name = ruler.monarch_name || ruler.name || 'Souverain sans nom';
  const title = reign.isCurrent
    ? `${name} (depuis ${reign.startYear ?? '?'})`
    : `${name} (${reign.startYear ?? '?'} – ${reign.endYear ?? '?'})`;

  const facts = [];
  if (reign.startYear !== null && reign.endYear !== null) {
    facts.push(`Règne de ${years(reign.endYear - reign.startYear)}`);
  }
  facts.push(`Dynastie : ${ruler.dynasty || '—'}`);
  facts.push(`ADM ${num(ruler.adm)} · DIP ${num(ruler.dip)} · MIL ${num(ruler.mil)}`);
  facts.push(
    `Provinces : ${num(counts.start)} au début, ${num(counts.end)} ${reign.isCurrent ? 'à la date de la partie' : 'à la fin du règne'}`,
  );

  return subsection(
    title,
    h('p', null, facts.join(' · ')),
    provincesBlock(data.events, ctx),
    warsBlock(data.wars, ctx),
    battlesBlock(data.battles, ctx),
  );
}

export async function render(root) {
  document.title = 'Chronique du pays — Chronique';

  const [meta] = await query(
    'SELECT player_tag, player_country_name, start_date, "date" AS game_date FROM eu4_meta LIMIT 1',
  );
  const tag = meta?.player_tag || null;
  if (!tag) {
    root.append(
      h(
        'div',
        { class: 'chronicle-view' },
        article('Chronique du pays', {
          tagline: TAGLINE,
          lead: muted('Aucun pays joué n’est enregistré dans cette partie.'),
        }),
      ),
    );
    return;
  }

  const [rulerRows, warRows, battleRows, ownerRows, provinceRows, countryRows] = await Promise.all([
    loadRulers(tag, ['monarch']),
    query(`
      SELECT p.war_id, p.side, p.joined, w.name, w.start_date, w.end_date, w.active, w.outcome,
        w.original_attacker, w.original_defender
      FROM eu4_war_participants p
      JOIN eu4_wars w ON w.id = p.war_id
      WHERE p.tag = ${sqlString(tag)}
    `),
    query(`
      SELECT "date", name, location, attacker_country, defender_country, attacker_won,
        attacker_losses, defender_losses
      FROM eu4_battles
      WHERE attacker_country = ${sqlString(tag)} OR defender_country = ${sqlString(tag)}
    `),
    // Full history of every province the player owned at some point; null dates (game start) come first.
    query(`
      SELECT province_id, "date", owner
      FROM eu4_province_owners
      WHERE province_id IN (SELECT province_id FROM eu4_province_owners WHERE owner = ${sqlString(tag)})
      ORDER BY province_id, "date" IS NOT NULL, ${DATE_KEY('"date"')}
    `),
    query('SELECT id, name, base_tax, base_production, base_manpower FROM eu4_provinces'),
    query('SELECT tag, name, map_color FROM eu4_countries'),
  ]);

  const countries = new Map(countryRows.map((c) => [c.tag, c]));
  const provinces = new Map(provinceRows.map((p) => [Number(p.id), p]));
  const name = countries.get(tag)?.name || meta.player_country_name || tag;
  const color = countries.get(tag)?.map_color ?? null;
  document.title = `Chronique de ${name} — Chronique`;

  const gameKey = dateKey(meta.game_date) ?? Infinity;
  const gameYear = ckYear(meta.game_date) ?? (rulerRows.length ? ckYear(rulerRows[rulerRows.length - 1].date) : null);
  const reigns = buildReigns(rulerRows, gameKey, gameYear);

  if (reigns.length === 0) {
    root.append(
      h(
        'div',
        { class: 'chronicle-view' },
        article(`Chronique de ${name}`, {
          tagline: TAGLINE,
          lead: muted('Aucun souverain connu pour ce pays.'),
        }),
      ),
    );
    return;
  }

  const histories = historiesOf(ownerRows);
  const events = provinceEvents(histories, tag);
  const wars = warsOf(warRows, countries);
  const battles = battlesOf(battleRows, tag);

  // Each event belongs to the reign that contains its date.
  const perReign = reigns.map(() => ({ events: [], wars: [], battles: [] }));
  const reignOf = (key) => reigns.findIndex((reign) => inReign(reign, key));
  for (const e of events) {
    const i = reignOf(e.key);
    if (i >= 0) perReign[i].events.push(e);
  }
  for (const w of wars) {
    const i = reignOf(dateKey(w.since));
    if (i >= 0) perReign[i].wars.push(w);
  }
  for (const b of battles) {
    const i = reignOf(dateKey(b.date));
    if (i >= 0) perReign[i].battles.push(b);
  }
  for (const data of perReign) {
    data.events.sort((a, b) => a.key - b.key);
    data.wars.sort((a, b) => keyOrMax(dateKey(a.since)) - keyOrMax(dateKey(b.since)));
    data.battles.sort((a, b) => keyOrMax(dateKey(a.date)) - keyOrMax(dateKey(b.date)));
  }

  const ctx = { countries, provinces };
  const firstYear = reigns[0].startYear ?? gameYear ?? 0;
  const lastYear = Math.max(gameYear ?? firstYear, firstYear + 1);

  const timelineWars = wars
    .filter((w) => yearPosition(w.since) !== null)
    .map((w) => ({
      year: yearPosition(w.since),
      outcome: w.outcome === 'Victoire' ? 'win' : w.outcome === 'Défaite' ? 'loss' : null,
      label: `${w.name || `Guerre ${w.id}`} (${ckDate(w.since)}) — ${w.outcome}`,
      href: `#/eu4/war/${encodeURIComponent(w.id)}`,
    }));
  const timelineBattles = battles
    .filter((b) => b.outcome !== 'Inconnue' && yearPosition(b.date) !== null)
    .map((b) => ({
      year: yearPosition(b.date),
      won: b.outcome === 'Victoire',
      label: `${b.name || 'Bataille'} (${ckDate(b.date)}) — ${b.outcome}`,
    }));

  const period =
    meta.start_date && meta.game_date
      ? `Période : du ${ckDate(meta.start_date)} au ${ckDate(meta.game_date)}`
      : null;
  const count = reigns.length;
  const lead = h(
    'p',
    null,
    countryWithFlag(tag, name, color),
    ` est le pays joué : ${count} ${count > 1 ? 'règnes successifs' : 'règne'}`,
    period ? ` · ${period}` : '',
    '.',
  );

  const body = article(
    `Chronique de ${name}`,
    { tagline: TAGLINE, lead },
    section(
      'Frise',
      frise({
        firstYear,
        lastYear,
        reigns: reigns.map((reign, i) => ({
          ordinal: i + 1,
          name: rulerName(reign.ruler),
          startYear: reign.startYear,
          endYear: reign.endYear,
          href: null,
        })),
        realmSize: realmSizeSeries(histories, tag, firstYear, lastYear),
        realmLabel: ['Étendue du', 'pays'],
        realmUnit: 'provinces',
        titles: [],
        wars: timelineWars,
        battles: timelineBattles,
      }),
    ),
    section(
      'Règnes',
      reigns.map((reign, i) =>
        reignSubsection(
          reign,
          perReign[i],
          {
            start: reign.startKey === null ? null : ownedAt(histories, tag, reign.startKey),
            end: ownedAt(histories, tag, reign.endKey),
          },
          ctx,
        ),
      ),
    ),
  );

  root.append(h('div', { class: 'chronicle-view' }, body));
}
