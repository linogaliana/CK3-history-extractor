import { h, link, plainLink, ckDate, article, section, wikitable } from '../../core/ui.js';
import { makeT, fmtNum } from '../../core/i18n.js';
import {
  tryQuery,
  baronyOfProvinces,
  epidemicName,
  epidemicTypeLabel,
  intensityLabel,
  dateIndex,
} from '../labels.js';

const t = makeT({
  fr: {
    'pageTitle': 'Épidémies — Chronique',
    'title': 'Épidémies',
    'intro': ({ count }) => `La sauvegarde contient ${count} épidémie${count > 1 ? 's' : ''}.`,
    'intro.none': 'Aucune épidémie dans cette sauvegarde.',
    'recent': 'La sauvegarde ne conserve que les épidémies récentes.',
    'table.name': 'Épidémie',
    'table.type': 'Type',
    'table.intensity': 'Intensité',
    'table.start': 'Début',
    'table.origin': 'Origine',
    'table.provinces': 'Provinces touchées',
    'table.characters': 'Personnages infectés',
    'table.deaths': 'Décès',
  },
  en: {
    'pageTitle': 'Epidemics — Chronicle',
    'title': 'Epidemics',
    'intro': ({ count }) => `The save holds ${count} epidemic${count > 1 ? 's' : ''}.`,
    'intro.none': 'No epidemic in this save.',
    'recent': 'The save only keeps the recent epidemics.',
    'table.name': 'Epidemic',
    'table.type': 'Type',
    'table.intensity': 'Intensity',
    'table.start': 'Start',
    'table.origin': 'Origin',
    'table.provinces': 'Infected provinces',
    'table.characters': 'Infected characters',
    'table.deaths': 'Deaths',
  },
});

// A count cell, or a dash when unknown.
const count = (v) => (v == null ? '—' : fmtNum(v));

export async function render(root) {
  document.title = t('pageTitle');
  const epidemics = (await tryQuery('SELECT * FROM epidemics')).sort(
    (x, y) => dateIndex(x.creation_date) - dateIndex(y.creation_date),
  );
  const origins = await baronyOfProvinces(epidemics.map((e) => e.start_province));

  const rows = epidemics.map((e) => {
    const origin = origins.get(Number(e.start_province)) ?? null;
    return [
      plainLink('epidemic', { id: Number(e.id), name: epidemicName(e) }),
      epidemicTypeLabel(e.type, e.type_name),
      intensityLabel(e.intensity, e.intensity_name),
      ckDate(e.creation_date),
      origin ? link('title', origin) : e.start_province != null ? String(e.start_province) : '—',
      count(e.num_infected_provinces),
      count(e.num_infected_characters),
      count(e.num_character_deaths),
    ];
  });

  const headers = [
    t('table.name'),
    t('table.type'),
    t('table.intensity'),
    t('table.start'),
    t('table.origin'),
    t('table.provinces'),
    t('table.characters'),
    t('table.deaths'),
  ];

  root.append(
    article(
      t('title'),
      { lead: h('p', null, epidemics.length ? t('intro', { count: epidemics.length }) : t('intro.none')) },
      section(
        null,
        epidemics.length ? wikitable(headers, rows) : null,
        epidemics.length ? h('p', { class: 'muted' }, t('recent')) : null,
      ),
    ),
  );
}
