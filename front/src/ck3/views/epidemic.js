import { query, sqlId } from '../../core/db.js';
import { h, link, ckDate, article, section, infobox, wikitable } from '../../core/ui.js';
import { makeT, fmtNum } from '../../core/i18n.js';
import { realmMap } from '../locator.js';
import {
  tryQuery,
  rowsById,
  refOf,
  baronyOfProvinces,
  epidemicName,
  epidemicTypeLabel,
  intensityLabel,
  dateIndex,
} from '../labels.js';

const t = makeT({
  fr: {
    'error.notFound': 'Épidémie introuvable',
    'pageTitle': '{name} — Chronique',
    'quoted': '« {name} »',
    'lead.isA': ({ type }) => ` est une épidémie de ${type}`,
    'lead.intensity': ({ intensity }) => `, d’intensité ${intensity}`,
    'lead.start': ({ date }) => `, apparue le ${date}`,
    'lead.origin': ' à ',
    'lead.spread': ({ provinces, characters }) =>
      `Elle a touché ${fmtNum(provinces)} ${provinces > 1 ? 'provinces' : 'province'} et infecté ${fmtNum(characters)} personnage${characters > 1 ? 's' : ''}.`,
    'info.subtitle': 'Épidémie',
    'info.type': 'Type',
    'info.intensity': 'Intensité',
    'info.start': 'Début',
    'info.end': 'Fin',
    'info.origin': 'Origine',
    'info.provinces': 'Provinces touchées',
    'info.characters': 'Personnages infectés',
    'info.deaths': 'Décès',
    'section.spread': 'Propagation',
    'section.characters': 'Personnages infectés',
    'table.province': 'Baronnie',
    'table.start': 'Début',
    'table.peak': 'Pic',
    'table.recovery': 'Rétablissement',
    'table.end': 'Fin',
    'table.rate': 'Taux d’infection',
    'legend.hint': 'couleur : du plus ancien (rouge) au plus récent (jaune)',
    'empty.provinces': 'Aucune province enregistrée.',
    'empty.characters': 'Aucun personnage enregistré.',
    'characters.more': ({ count }) => `… et ${count} autres`,
    'map.omitted': 'Carte de propagation omise :',
  },
  en: {
    'error.notFound': 'Epidemic not found',
    'pageTitle': '{name} — Chronicle',
    'quoted': '“{name}”',
    'lead.isA': ({ type }) => ` is an epidemic of ${type}`,
    'lead.intensity': ({ intensity }) => `, of ${intensity} intensity`,
    'lead.start': ({ date }) => `, first seen on ${date}`,
    'lead.origin': ' at ',
    'lead.spread': ({ provinces, characters }) =>
      `It struck ${fmtNum(provinces)} ${provinces > 1 ? 'provinces' : 'province'} and infected ${fmtNum(characters)} character${characters > 1 ? 's' : ''}.`,
    'info.subtitle': 'Epidemic',
    'info.type': 'Type',
    'info.intensity': 'Intensity',
    'info.start': 'Start',
    'info.end': 'End',
    'info.origin': 'Origin',
    'info.provinces': 'Infected provinces',
    'info.characters': 'Infected characters',
    'info.deaths': 'Deaths',
    'section.spread': 'Spread',
    'section.characters': 'Infected characters',
    'table.province': 'Barony',
    'table.start': 'Start',
    'table.peak': 'Peak',
    'table.recovery': 'Recovery',
    'table.end': 'End',
    'table.rate': 'Infection rate',
    'legend.hint': 'colour: from the earliest (red) to the latest (yellow)',
    'empty.provinces': 'No province recorded.',
    'empty.characters': 'No character recorded.',
    'characters.more': ({ count }) => `… and ${count} more`,
    'map.omitted': 'Spread map omitted:',
  },
});

// Characters listed on the page; the rest is a count.
const CHARACTER_LIMIT = 50;
// Colour scale of the spread map, from the earliest province (first stop) to the latest (last stop).
const RAMP = ['#67000d', '#cb181d', '#fb6a4a', '#fdae61', '#ffffb2'];
const RAMP_RGB = RAMP.map((hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)));

// Colour at `ratio` (0 to 1) along RAMP, interpolated piecewise between consecutive stops.
function heatColor(ratio) {
  const pos = Math.min(1, Math.max(0, ratio)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(pos));
  const f = pos - i;
  const [a, b] = [RAMP_RGB[i], RAMP_RGB[i + 1]];
  return '#' + a.map((c, k) => Math.round(c + (b[k] - c) * f).toString(16).padStart(2, '0')).join('');
}

export async function render(root, params) {
  const sid = sqlId(params.id);
  const rows = await query(`SELECT * FROM epidemics WHERE id = ${sid}`);
  const e = rows[0];
  if (!e) throw new Error(t('error.notFound'));
  const name = epidemicName(e);
  document.title = t('pageTitle', { name });

  // Provinces ordered by first infection. The table is optional: without it there is no map or province list.
  const provinces = (await tryQuery(`SELECT * FROM epidemic_provinces WHERE epidemic_id = ${sid}`)).sort(
    (x, y) => dateIndex(x.start_date) - dateIndex(y.start_date),
  );
  const characterIds = (Array.isArray(e.characters) ? e.characters : []).filter((x) => x !== null && x !== undefined);
  const shownIds = characterIds.slice(0, CHARACTER_LIMIT);

  const [baronies, chars] = await Promise.all([
    baronyOfProvinces([e.start_province, ...provinces.map((p) => p.province)]),
    rowsById('characters', 'id, name', shownIds),
  ]);
  const origin = baronies.get(Number(e.start_province)) ?? null;

  // Dates: the first and last infection starts, and the end of the epidemic (latest end date).
  const dated = provinces.filter((p) => Number.isFinite(dateIndex(p.start_date)));
  const first = dated.length ? dated[0].start_date : null;
  const last = dated.length ? dated[dated.length - 1].start_date : null;
  const endDate = provinces
    .map((p) => p.end_date)
    .filter((s) => Number.isFinite(dateIndex(s)))
    .reduce((best, s) => (best === null || dateIndex(s) > dateIndex(best) ? s : best), null);

  const lo = dateIndex(first);
  const hi = dateIndex(last);
  const colorOf = (s) => {
    const k = dateIndex(s);
    const ratio = hi > lo && Number.isFinite(k) ? (k - lo) / (hi - lo) : 0;
    return heatColor(Math.min(1, Math.max(0, ratio)));
  };

  // Map fills: each infected province with a known start date, coloured by its infection date.
  const fills = dated.map((p) => [Number(p.province), colorOf(p.start_date)]);
  // The map is drawn after the page, into this slot.
  const mapSlot = fills.length ? h('div', { class: 'epidemic-map' }) : null;

  const typeText = epidemicTypeLabel(e.type, e.type_name);
  const intensityText = intensityLabel(e.intensity, e.intensity_name);
  const provinceCount = e.num_infected_provinces ?? provinces.length;
  const characterCount = e.num_infected_characters ?? characterIds.length;

  const leadNode = h(
    'p',
    null,
    h('b', null, t('quoted', { name })),
    t('lead.isA', { type: typeText.toLowerCase() }),
    e.intensity || e.intensity_name ? t('lead.intensity', { intensity: intensityText.toLowerCase() }) : null,
    e.creation_date ? t('lead.start', { date: ckDate(e.creation_date) }) : null,
    origin ? [t('lead.origin'), link('title', origin)] : null,
    '. ',
    t('lead.spread', { provinces: Number(provinceCount) || 0, characters: Number(characterCount) || 0 }),
  );

  const infoRows = [
    [t('info.type'), typeText],
    [t('info.intensity'), intensityText],
    [t('info.start'), e.creation_date ? ckDate(e.creation_date) : null],
    [t('info.end'), endDate ? ckDate(endDate) : null],
    [t('info.origin'), origin ? link('title', origin) : null],
    [t('info.provinces'), e.num_infected_provinces != null ? fmtNum(e.num_infected_provinces) : null],
    [t('info.characters'), e.num_infected_characters != null ? fmtNum(e.num_infected_characters) : null],
    [t('info.deaths'), e.num_character_deaths != null ? fmtNum(e.num_character_deaths) : null],
  ];

  const provinceRows = provinces.map((p) => {
    const barony = baronies.get(Number(p.province)) ?? null;
    return [
      barony ? link('title', barony) : String(p.province),
      ckDate(p.start_date),
      ckDate(p.max_infection_date),
      ckDate(p.recovery_start_date),
      ckDate(p.end_date),
      p.infection_rate != null ? `${fmtNum(p.infection_rate, { maximumFractionDigits: 1 })} %` : '—',
    ];
  });

  const personList = h(
    'ul',
    { class: 'columns' },
    shownIds.map((id) => h('li', null, link('character', refOf(id, chars)))),
  );
  const moreCount = characterIds.length - shownIds.length;

  root.append(
    article(
      name,
      {
        infobox: infobox(name, infoRows, { subtitle: t('info.subtitle') }),
        lead: leadNode,
      },
      section(
        t('section.spread'),
        mapSlot,
        provinceRows.length
          ? wikitable(
              [
                t('table.province'),
                t('table.start'),
                t('table.peak'),
                t('table.recovery'),
                t('table.end'),
                t('table.rate'),
              ],
              provinceRows,
            )
          : h('p', { class: 'muted' }, t('empty.provinces')),
      ),
      section(
        t('section.characters'),
        shownIds.length
          ? [personList, moreCount > 0 ? h('p', { class: 'muted' }, t('characters.more', { count: moreCount })) : null]
          : h('p', { class: 'muted' }, t('empty.characters')),
      ),
    ),
  );

  if (mapSlot) {
    const legendBar = h('span', {
      style: `display:inline-block;width:180px;height:10px;vertical-align:middle;background:linear-gradient(to right, ${RAMP.join(', ')})`,
    });
    realmMap({ provinces: fills, width: 560 })
      .then((figure) => {
        if (!figure) {
          mapSlot.remove();
          return;
        }
        mapSlot.append(
          figure,
          h('p', { class: 'muted' }, legendBar, ' ', ckDate(first), ' → ', ckDate(last), ' — ', t('legend.hint')),
        );
      })
      .catch((err) => {
        mapSlot.remove();
        console.warn(t('map.omitted'), err?.message ?? err);
      });
  }
}
