// Common state page: a CK3 realm and the EU4 country of the same name (route #/etat/<TAG>).
import './commons.css';
import { query, sqlId, sqlString } from '../db.js';
import { h, link, ckDate, parseJson, article, section, infobox, wikitable } from '../ui.js';
import { gameBadges } from '../badge.js';
import { allStates, dynastyForEu4Name, dynastyLink } from '../world.js';
import { TIER_FR, dateKey, eu4CountryLink, rulerName } from './commons.js';

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const NO_PAGE = 'Aucune page commune pour ce pays.';

// CK3 holders from titles.history: [date, holder | null, reason]. Null holders are skipped;
// the end of a reign is the date of the next entry, whatever its holder.
function ck3Reigns(raw) {
  const parsed = parseJson(raw);
  const entries = (Array.isArray(parsed) ? parsed : [])
    .filter((e) => Array.isArray(e))
    .map((e) => ({ date: e[0], holder: e[1] || null }))
    .sort((a, b) => dateKey(a.date) - dateKey(b.date));
  const reigns = [];
  entries.forEach((e, i) => {
    if (!e.holder) return;
    reigns.push({ date: e.date, holder: e.holder, end: entries[i + 1]?.date ?? null });
  });
  return reigns;
}

// House of each CK3 holder, from characters.house (null when the holder is unknown).
async function holderHouses(reigns) {
  const ids = [...new Set(reigns.map((r) => r.holder.id).filter((id) => id != null))];
  if (!ids.length) return new Map();
  const rows = await query(
    `SELECT id, house FROM characters WHERE id IN (${ids.map((id) => sqlId(id)).join(', ')})`,
  );
  return new Map(rows.map((r) => [r.id, r.house]));
}

function infoboxRows(st, title, country) {
  const tierLabel = TIER_FR[st.ck3Tier] ?? st.ck3Tier;
  const color = country && HEX_RE.test(String(country.map_color ?? '')) ? country.map_color : null;
  return {
    rows: [
      { header: 'Crusader Kings III' },
      ['Rang', tierLabel],
      ['Titre', link('title', { id: st.ck3TitleId, name: st.ck3Name })],
      ['Culture', title?.culture?.name ?? null],
      ['Religion', title?.faith?.name ?? null],
      { header: 'Europa Universalis IV' },
      ['Pays', eu4CountryLink(st.tag, st.eu4Name)],
      ['Culture', country?.culture_name ?? null],
      ['Religion', country?.religion_name ?? null],
    ],
    swatch: color
      ? h('span', {
          class: 'state-swatch',
          style: `background-color: ${color}`,
          title: color,
          'aria-hidden': 'true',
        })
      : null,
  };
}

export async function render(root, params) {
  const tag = String(params.id ?? '');
  const st = (await allStates()).find((s) => s.tag === tag);
  if (!st) {
    document.title = 'Page commune — Chronique';
    root.append(article(tag || 'Page commune', {}, h('p', { class: 'muted' }, NO_PAGE)));
    return;
  }

  const [titleRows, countryRows, rulers] = await Promise.all([
    query(`SELECT id, name, culture, faith, history FROM titles WHERE id = ${sqlId(st.ck3TitleId)}`),
    query(
      `SELECT tag, name, map_color, culture_name, religion_name FROM eu4_countries WHERE tag = ${sqlString(tag)}`,
    ),
    query(
      `SELECT name, monarch_name, dynasty, "date", reign_end FROM eu4_rulers ` +
        `WHERE tag = ${sqlString(tag)} AND kind = 'monarch'`,
    ),
  ]);
  const title = titleRows[0] ?? null;
  const country = countryRows[0] ?? null;
  const eu4Name = country?.name || st.eu4Name;
  document.title = `${eu4Name} — Chronique`;

  const reigns = title ? ck3Reigns(title.history) : [];
  const houses = await holderHouses(reigns);

  const dynastyIds = new Map();
  for (const name of new Set(rulers.map((r) => r.dynasty).filter(Boolean))) {
    dynastyIds.set(name, await dynastyForEu4Name(name));
  }

  const ck3Entries = reigns.map((r) => ({
    key: dateKey(r.date),
    cells: [
      gameBadges(['ck3']),
      ckDate(r.date),
      link('character', r.holder),
      link('house', houses.get(r.holder.id) ?? null),
      r.end ? ckDate(r.end) : 'en cours',
    ],
  }));
  const eu4Entries = rulers.map((r) => {
    const dynasty = r.dynasty || null;
    const merged = dynasty ? dynastyIds.get(dynasty) : null;
    return {
      key: dateKey(r.date),
      cells: [
        gameBadges(['eu4']),
        ckDate(r.date),
        rulerName(r),
        merged ? dynastyLink(merged, dynasty) : dynasty || '—',
        r.reign_end ? ckDate(r.reign_end) : 'en cours',
      ],
    };
  });
  const timeline = [...ck3Entries, ...eu4Entries].sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? -1 : 1));

  const { rows: infoRows, swatch } = infoboxRows(st, title, country);
  const tierLabel = (TIER_FR[st.ck3Tier] ?? st.ck3Tier).toLowerCase();
  const lead = h(
    'p',
    null,
    `${tierLabel === 'empire' ? 'L’empire' : `Le ${tierLabel}`} de ${st.ck3Name} de Crusader Kings III se poursuit dans Europa Universalis IV`,
    eu4Name !== st.ck3Name ? ` sous le nom de ${eu4Name}` : '',
    '.',
  );

  root.append(
    article(
      eu4Name,
      {
        infobox: infobox(eu4Name, infoRows, { subtitle: 'Page commune', image: swatch }),
        lead,
      },
      section(
        'Souverains au fil des siècles',
        timeline.length
          ? wikitable(['Jeu', 'Date', 'Souverain', 'Dynastie', 'Fin du règne'], timeline.map((e) => e.cells))
          : h('p', { class: 'muted' }, 'Aucun souverain connu.'),
      ),
    ),
  );
}
