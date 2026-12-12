import './wars.css';
import { query } from '../db.js';
import { h, ckDate, ckYear, article, section, linkDecoration } from '../ui.js';
import { GAME_INFO, hasGame } from '../games.js';
import { gameBadges } from '../badge.js';
import { ck3Wars } from '../ck3wars.js';
import { columnsOf } from '../../eu4/sql.js';
import { outcomeText, endText, num } from '../../eu4/format.js';
import { locale, makeT } from '../i18n.js';

const t = makeT({
  fr: {
    title: 'Guerres',
    doc_title: 'Guerres — Chronique',
    list_section: 'Liste des guerres',
    ck3_note:
      'Les guerres de CK3 sont reconstituées à partir des souvenirs des personnages, sauf les guerres en cours, lues dans la sauvegarde.',
    ck3_outcome_attacker: 'Victoire des attaquants',
    ck3_outcome_defender: 'Victoire des défenseurs',
    ck3_outcome_white_peace: 'Paix blanche',
    ongoing: 'en cours',
    war_fallback_name: 'Guerre {id}',
    col_game: 'Jeu',
    col_name: 'Guerre',
    col_start: 'Début',
    col_end: 'Fin',
    col_attacker: 'Attaquant',
    col_defender: 'Défenseur',
    col_cb: 'Casus belli',
    col_issue: 'Issue',
    col_losses: 'Pertes',
    aria_start_min: 'Début : année minimale',
    aria_start_max: 'Début : année maximale',
    aria_attacker: 'Filtrer par attaquant',
    aria_defender: 'Filtrer par défenseur',
    aria_cb: 'Filtrer par casus belli',
    aria_game: 'Filtrer par jeu',
    all: 'Tous',
    field_start_from: 'Début, de',
    field_start_to: 'à',
    count: ({ n, total }) => `${n} ${n > 1 ? 'guerres affichées' : 'guerre affichée'} sur ${total}`,
    no_wars: 'Aucune guerre dans les sauvegardes chargées.',
    show_more: 'Afficher plus',
  },
  en: {
    title: 'Wars',
    doc_title: 'Wars — Chronique',
    list_section: 'List of wars',
    ck3_note:
      'The CK3 wars are reconstructed from the memories of the characters, except the wars in progress, read from the save.',
    ck3_outcome_attacker: 'Attacker victory',
    ck3_outcome_defender: 'Defender victory',
    ck3_outcome_white_peace: 'White peace',
    ongoing: 'ongoing',
    war_fallback_name: 'War {id}',
    col_game: 'Game',
    col_name: 'War',
    col_start: 'Start',
    col_end: 'End',
    col_attacker: 'Attacker',
    col_defender: 'Defender',
    col_cb: 'Casus belli',
    col_issue: 'Outcome',
    col_losses: 'Losses',
    aria_start_min: 'Start: minimum year',
    aria_start_max: 'Start: maximum year',
    aria_attacker: 'Filter by attacker',
    aria_defender: 'Filter by defender',
    aria_cb: 'Filter by casus belli',
    aria_game: 'Filter by game',
    all: 'All',
    field_start_from: 'Start, from',
    field_start_to: 'to',
    count: ({ n, total }) => `${n} ${n > 1 ? 'wars shown' : 'war shown'} of ${total}`,
    no_wars: 'No war in the loaded saves.',
    show_more: 'Show more',
  },
});

const MAX_ROWS = 500;
// Keys of the outcome labels of the CK3 wars.
const CK3_OUTCOME = {
  attacker: 'ck3_outcome_attacker',
  defender: 'ck3_outcome_defender',
  white_peace: 'ck3_outcome_white_peace',
};
const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;

// Sortable integer key for a "Y.M.D" date (null when unparseable).
function dateKey(s) {
  const m = DATE_RE.exec(String(s ?? '').trim());
  if (!m) return null;
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
}

// Lower-case text without accents, for the accent- and case-insensitive filters.
function normalize(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

// Turns a raw war (either game) into the row shape the table filters and sorts.
function prepare(row) {
  return {
    ...row,
    startKey: dateKey(row.start_date),
    endKey: dateKey(row.end_date),
    startYear: ckYear(row.start_date),
    attackerN: normalize(row.attacker),
    defenderN: normalize(row.defender),
  };
}

// EU4 wars. The casus belli name column is optional (older extractions): the raw key is the fallback.
async function loadEu4Wars() {
  if (!hasGame('eu4')) return [];
  const columns = await columnsOf('eu4_wars');
  const casusBelli = columns.has('casus_belli_name')
    ? 'COALESCE(w.casus_belli_name, w.casus_belli)'
    : 'w.casus_belli';
  const rows = await query(
    `SELECT w.id, w.name, w.active, w.start_date, w.end_date, w.outcome, ` +
      `w.original_attacker, w.original_defender, oa.name AS attacker_name, od.name AS defender_name, ` +
      `${casusBelli} AS casus_belli, l.total_losses, l.n_losses ` +
      `FROM eu4_wars w ` +
      `LEFT JOIN eu4_countries oa ON oa.tag = w.original_attacker ` +
      `LEFT JOIN eu4_countries od ON od.tag = w.original_defender ` +
      `LEFT JOIN (SELECT war_id, CAST(SUM(losses) AS BIGINT) AS total_losses, COUNT(losses) AS n_losses ` +
      `FROM eu4_war_participants GROUP BY war_id) l ON l.war_id = w.id`,
  );
  return rows.map((w) =>
    prepare({
      game: 'eu4',
      id: w.id,
      name: w.name || t('war_fallback_name', { id: w.id }),
      href: `#/eu4/war/${w.id}`,
      start_date: w.start_date,
      end_date: w.end_date,
      end: endText(w),
      attacker: w.attacker_name || w.original_attacker || '',
      defender: w.defender_name || w.original_defender || '',
      casus_belli: w.casus_belli || null,
      issue: outcomeText(w.outcome) ?? (w.active ? t('ongoing') : '—'),
      // Total deaths of all participants; null when no participant has a loss count.
      losses: Number(w.n_losses) > 0 ? Number(w.total_losses) : null,
    }),
  );
}

// CK3 wars: reconstructed ones, and those in progress (active). The casus belli is null when unknown.
async function loadCk3Wars() {
  const wars = await ck3Wars();
  return wars.map((w) =>
    prepare({
      game: 'ck3',
      id: w.id,
      name: w.name,
      href: `#/ck3/guerre/${w.id}`,
      start_date: w.start_date,
      end_date: w.end_date,
      end: w.end_date ? ckDate(w.end_date) : w.active ? t('ongoing') : '—',
      attacker: w.attacker.name,
      defender: w.defender.name,
      attackerId: w.attacker.id,
      defenderId: w.defender.id,
      casus_belli: w.casus_belli ?? null,
      issue: w.active ? t('ongoing') : (CK3_OUTCOME[w.outcome] ? t(CK3_OUTCOME[w.outcome]) : '—'),
      losses: null,
    }),
  );
}

// Columns: header label key (see t), and the value used for sorting (null values always go last).
const COLUMNS = [
  { key: 'game', label: 'col_game', value: (r) => r.game },
  { key: 'name', label: 'col_name', value: (r) => r.name },
  { key: 'start', label: 'col_start', value: (r) => r.startKey },
  { key: 'end', label: 'col_end', value: (r) => r.endKey },
  { key: 'attacker', label: 'col_attacker', value: (r) => r.attacker },
  { key: 'defender', label: 'col_defender', value: (r) => r.defender },
  { key: 'cb', label: 'col_cb', value: (r) => r.casus_belli },
  { key: 'issue', label: 'col_issue', value: (r) => r.issue },
  { key: 'losses', label: 'col_losses', value: (r) => r.losses },
];

function compareRows(a, b, column, dir) {
  const va = column.value(a);
  const vb = column.value(b);
  const emptyA = va === null || va === undefined || va === '';
  const emptyB = vb === null || vb === undefined || vb === '';
  if (emptyA || emptyB) {
    if (emptyA && emptyB) return 0;
    return emptyA ? 1 : -1;
  }
  const cmp = typeof va === 'number' && typeof vb === 'number'
    ? va - vb
    : String(va).localeCompare(String(vb), locale());
  return cmp * dir;
}

// Filter values from the query string; empty strings mean "no filter".
function readParams(search) {
  const p = new URLSearchParams(search ?? '');
  return {
    de: p.get('de') ?? '',
    au: p.get('au') ?? '',
    a: p.get('a') ?? '',
    d: p.get('d') ?? '',
    cb: p.get('cb') ?? '',
    jeu: p.get('jeu') ?? '',
  };
}

function parseYear(text) {
  const t = String(text ?? '').trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

export async function render(root, params) {
  document.title = t('doc_title');
  const [eu4Rows, ck3Rows] = await Promise.all([loadEu4Wars(), loadCk3Wars()]);
  const rows = [...eu4Rows, ...ck3Rows];
  const both = hasGame('ck3') && hasGame('eu4');
  const init = readParams(params?.search);

  const field = (label, control) =>
    h('label', { class: 'wars-field' }, h('span', { class: 'wars-field-label' }, label), control);

  const yearMin = h('input', {
    type: 'number',
    step: '1',
    class: 'wars-year',
    'aria-label': t('aria_start_min'),
  });
  const yearMax = h('input', {
    type: 'number',
    step: '1',
    class: 'wars-year',
    'aria-label': t('aria_start_max'),
  });
  const attacker = h('input', {
    type: 'search',
    class: 'wars-text',
    'aria-label': t('aria_attacker'),
  });
  const defender = h('input', {
    type: 'search',
    class: 'wars-text',
    'aria-label': t('aria_defender'),
  });

  // Distinct casus belli texts with their number of wars, most frequent first.
  const cbCounts = new Map();
  for (const row of rows) {
    if (row.casus_belli) cbCounts.set(row.casus_belli, (cbCounts.get(row.casus_belli) ?? 0) + 1);
  }
  const cbSelect = h(
    'select',
    { class: 'wars-select', 'aria-label': t('aria_cb') },
    h('option', { value: '' }, t('all')),
    [...cbCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], locale()))
      .map(([text, count]) => h('option', { value: text }, `${text} (${count})`)),
  );

  const jeuSelect = both
    ? h(
        'select',
        { class: 'wars-select', 'aria-label': t('aria_game') },
        h('option', { value: '' }, t('all')),
        h('option', { value: 'ck3' }, GAME_INFO.ck3.label),
        h('option', { value: 'eu4' }, GAME_INFO.eu4.label),
      )
    : null;

  // Initial state from the query string; a value that matches no option is ignored.
  yearMin.value = init.de;
  yearMax.value = init.au;
  attacker.value = init.a;
  defender.value = init.d;
  cbSelect.value = init.cb;
  if (jeuSelect) jeuSelect.value = init.jeu;

  let sort = { key: 'start', dir: -1 };
  let limit = MAX_ROWS;

  const headerCells = new Map();
  const headRow = h(
    'tr',
    null,
    COLUMNS.map((column) => {
      const th = h('th', { scope: 'col' });
      th.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'wars-sort',
            onclick: () => {
              if (sort.key === column.key) {
                sort = { key: column.key, dir: -sort.dir };
              } else {
                sort = { key: column.key, dir: ['start', 'losses'].includes(column.key) ? -1 : 1 };
              }
              refresh();
            },
          },
          t(column.label),
        ),
      );
      headerCells.set(column.key, th);
      return th;
    }),
  );
  const tbody = h('tbody');
  const table = h('table', { class: 'wikitable wars-table' }, h('thead', null, headRow), tbody);
  const count = h('p', { class: 'wars-count muted', 'aria-live': 'polite' });
  const more = h(
    'button',
    {
      type: 'button',
      class: 'wars-more',
      onclick: () => {
        limit += MAX_ROWS;
        refresh();
      },
    },
    t('show_more'),
  );

  // The filter state lives in the hash query string so that reloads and links keep it.
  function writeHash() {
    const p = new URLSearchParams();
    if (yearMin.value.trim()) p.set('de', yearMin.value.trim());
    if (yearMax.value.trim()) p.set('au', yearMax.value.trim());
    if (attacker.value.trim()) p.set('a', attacker.value.trim());
    if (defender.value.trim()) p.set('d', defender.value.trim());
    if (cbSelect.value) p.set('cb', cbSelect.value);
    if (jeuSelect && jeuSelect.value) p.set('jeu', jeuSelect.value);
    const qs = p.toString();
    history.replaceState(null, '', `#/guerres${qs ? `?${qs}` : ''}`);
  }

  function currentFilter() {
    return {
      min: parseYear(yearMin.value),
      max: parseYear(yearMax.value),
      a: normalize(attacker.value.trim()),
      d: normalize(defender.value.trim()),
      cb: cbSelect.value,
      jeu: jeuSelect ? jeuSelect.value : '',
    };
  }

  function matches(row, f) {
    if (f.jeu && row.game !== f.jeu) return false;
    if (f.cb && row.casus_belli !== f.cb) return false;
    if (f.a && !row.attackerN.includes(f.a)) return false;
    if (f.d && !row.defenderN.includes(f.d)) return false;
    if (f.min !== null && (row.startYear === null || row.startYear < f.min)) return false;
    if (f.max !== null && (row.startYear === null || row.startYear > f.max)) return false;
    return true;
  }

  function rowNode(row) {
    return h(
      'tr',
      null,
      h('td', null, gameBadges([row.game])),
      h('td', null, h('a', { class: 'ref ref-war', href: row.href }, row.name)),
      h('td', null, ckDate(row.start_date)),
      h('td', null, row.end),
      h('td', null, linkDecoration('character', row.attackerId), row.attacker || '—'),
      h('td', null, linkDecoration('character', row.defenderId), row.defender || '—'),
      h('td', null, row.casus_belli ?? '—'),
      h('td', null, row.issue),
      h('td', { class: 'wars-num' }, row.losses == null ? '—' : num(row.losses)),
    );
  }

  function refresh() {
    const column = COLUMNS.find((c) => c.key === sort.key);
    const filter = currentFilter();
    const shown = rows
      .filter((row) => matches(row, filter))
      .sort((a, b) => compareRows(a, b, column, sort.dir));
    const visible = shown.slice(0, limit);

    tbody.replaceChildren(...visible.map(rowNode));
    count.textContent = t('count', { n: shown.length, total: rows.length });
    more.hidden = visible.length >= shown.length;

    for (const c of COLUMNS) {
      const th = headerCells.get(c.key);
      const active = c.key === sort.key;
      th.setAttribute('aria-sort', active ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none');
      th.querySelector('.wars-sort').textContent = active
        ? `${t(c.label)} ${sort.dir > 0 ? '↑' : '↓'}`
        : t(c.label);
    }
  }

  function onFilterChange() {
    limit = MAX_ROWS;
    writeHash();
    refresh();
  }

  for (const control of [yearMin, yearMax, attacker, defender]) {
    control.addEventListener('input', onFilterChange);
  }
  for (const control of [cbSelect, jeuSelect]) {
    if (control) control.addEventListener('change', onFilterChange);
  }

  const body =
    rows.length === 0
      ? h('p', { class: 'muted' }, t('no_wars'))
      : h(
          'div',
          null,
          h(
            'div',
            { class: 'wars-filters' },
            field(t('field_start_from'), yearMin),
            field(t('field_start_to'), yearMax),
            field(t('col_attacker'), attacker),
            field(t('col_defender'), defender),
            field(t('col_cb'), cbSelect),
            jeuSelect ? field(t('col_game'), jeuSelect) : null,
          ),
          count,
          h('div', { class: 'wars-table-wrap' }, table),
          more,
        );

  root.append(
    article(
      t('title'),
      { tagline: hasGame('ck3') ? t('ck3_note') : undefined },
      section(t('list_section'), body),
    ),
  );

  if (rows.length > 0) refresh();
}
