// Common dynasty page: a CK3 house or dynasty and the EU4 dynasties of the same name (route #/dynastie/<id>).
import './commons.css';
import { query, sqlId, sqlString } from '../db.js';
import { h, link, ckDate, article, section, infobox, wikitable, chips } from '../ui.js';
import { allDynasties } from '../world.js';
import { dateKey, eu4CountryLink, rulerName } from './commons.js';

const ID_RE = /^([hd])(\d+)$/;
const NO_PAGE = 'Aucune page commune pour cette dynastie.';

function num(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n).toLocaleString('fr-FR') : null;
}

export async function render(root, params) {
  const entry = ID_RE.test(String(params.id ?? ''))
    ? (await allDynasties()).find((d) => d.id === params.id)
    : null;
  if (!entry) {
    document.title = 'Page commune — Chronique';
    root.append(article('Page commune', {}, h('p', { class: 'muted' }, NO_PAGE)));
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
  const kindWord = isHouse ? 'maison' : 'dynastie';

  const infoRows = [
    { header: 'Crusader Kings III' },
    ['Type', isHouse ? 'Maison' : 'Dynastie'],
    ['Dynastie', parent ? link('dynasty', parent) : null],
    ['Fondation', isHouse && ck3?.found_date ? ckDate(ck3.found_date) : null],
    ['Devise', ck3?.motto ? h('em', null, ck3.motto) : null],
    ['Chef actuel', leaders.length ? link('character', leaders[leaders.length - 1]) : null],
    ['Membres', num(ck3?.members)],
    ['Prestige', num(ck3?.prestige)],
    ['Prestige total', num(ck3?.prestige_tot)],
    { header: 'Europa Universalis IV' },
    ['Noms de dynastie', chips(entry.eu4Names)],
  ];

  const lead = h(
    'p',
    null,
    `La ${kindWord} `,
    h('b', null, name),
    ' de Crusader Kings III se poursuit dans Europa Universalis IV, sous ',
    entry.eu4Names.length > 1 ? 'les noms ' : 'le nom ',
    chips(entry.eu4Names),
    '.',
  );

  const sortedRulers = [...rulers].sort((a, b) => dateKey(a.date) - dateKey(b.date));
  const rulerRows = sortedRulers.map((r) => [
    rulerName(r),
    eu4CountryLink(r.tag, r.country_name),
    `${ckDate(r.date)} – ${r.reign_end ? ckDate(r.reign_end) : 'en cours'}`,
  ]);

  root.append(
    article(
      name,
      {
        infobox: infobox(name, infoRows, { subtitle: 'Dynastie commune' }),
        lead,
      },
      section(
        'Crusader Kings III',
        leaders.length
          ? h('ul', null, leaders.map((l) => h('li', null, link('character', l))))
          : h('p', { class: 'muted' }, 'Aucun chef connu.'),
      ),
      section(
        'Europa Universalis IV',
        rulerRows.length
          ? wikitable(['Nom', 'Pays', 'Règne'], rulerRows)
          : h('p', { class: 'muted' }, 'Aucun souverain connu.'),
      ),
    ),
  );
}
