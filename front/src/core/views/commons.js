// "Pages communes": index of the states and dynasties shared by CK3 and EU4 (route #/etats).
// The helpers exported here are also used by the state and merged dynasty pages.
import './commons.css';
import { h, link, article, section, wikitable, chips } from '../ui.js';
import { allStates, allDynasties, stateLink, dynastyLink } from '../world.js';
import { makeT, lang, locale } from '../i18n.js';

const t = makeT({
  fr: {
    docTitle: 'Pages communes — Chronique',
    pageTitle: 'Pages communes',
    notFound:
      'Les pages communes apparaissent lorsque les données de Crusader Kings III et d’Europa Universalis IV sont chargées toutes les deux.',
    colCommonPage: 'Page commune',
    colCk3Realm: 'Royaume CK3',
    colEu4Country: 'Pays EU4',
    colCk3Type: 'Type CK3',
    colEu4Names: 'Noms EU4',
    house: 'Maison',
    dynasty: 'Dynastie',
    intro:
      'Les pages communes réunissent sous un même nom un élément de Crusader Kings III et l’élément de même nom ' +
      'dans Europa Universalis IV : un royaume, un empire ou un duché de CK3 et le pays EU4 du même nom ; ' +
      'une maison ou une dynastie de CK3 et la dynastie EU4 du même nom. ' +
      'Une correspondance erronée se corrige dans le fichier data/correspondances.json (voir le README du front).',
    realmsCountries: 'Royaumes et pays',
    noCommonCountry: 'Aucun pays commun.',
    dynastiesHouses: 'Dynasties et maisons',
    noCommonDynasty: 'Aucune dynastie commune.',
  },
  en: {
    docTitle: 'Shared pages — Chronique',
    pageTitle: 'Shared pages',
    notFound:
      'Shared pages appear when the Crusader Kings III and Europa Universalis IV data are both loaded.',
    colCommonPage: 'Shared page',
    colCk3Realm: 'CK3 realm',
    colEu4Country: 'EU4 country',
    colCk3Type: 'CK3 type',
    colEu4Names: 'EU4 names',
    house: 'House',
    dynasty: 'Dynasty',
    intro:
      'Shared pages group under one name an element of Crusader Kings III and the element of the same name ' +
      'in Europa Universalis IV: a kingdom, an empire or a duchy of CK3 and the EU4 country of the same name; ' +
      'a house or a dynasty of CK3 and the EU4 dynasty of the same name. ' +
      'A wrong match is corrected in the file data/correspondances.json (see the front README).',
    realmsCountries: 'Realms and countries',
    noCommonCountry: 'No shared country.',
    dynastiesHouses: 'Dynasties and houses',
    noCommonDynasty: 'No shared dynasty.',
  },
});

// Display label of a CK3 title tier in the current language. Unknown tiers are returned as they are.
const TIER_LABEL = {
  fr: { Empire: 'Empire', Kingdom: 'Royaume', Duchy: 'Duché' },
  en: { Empire: 'Empire', Kingdom: 'Kingdom', Duchy: 'Duchy' },
};

export function tierLabel(tier) {
  return TIER_LABEL[lang()][tier] ?? tier;
}

// Sort key for "Y.M.D" dates (CK3 and EU4 share the format); null or unparsable dates sort last.
export function dateKey(s) {
  if (!s) return Infinity;
  const [y, m, d] = String(s).split('.').map(Number);
  if (!Number.isFinite(y)) return Infinity;
  return y * 10000 + (m || 0) * 100 + (d || 0);
}

export function eu4CountryLink(tag, name) {
  return h('a', { class: 'ref ref-country', href: `#/eu4/country/${encodeURIComponent(tag)}` }, name || tag);
}

// EU4 ruler display name: the regnal name when the save has one, else the plain name.
export function rulerName(r) {
  return r.monarch_name || r.name || '—';
}

function notFoundNote() {
  return h('p', { class: 'common-note' }, t('notFound'));
}

function statesTable(states) {
  return wikitable(
    [t('colCommonPage'), t('colCk3Realm'), t('colEu4Country')],
    states.map((s) => [
      stateLink(s.tag, s.eu4Name),
      h('span', null, `${tierLabel(s.ck3Tier)} `, link('title', { id: s.ck3TitleId, name: s.ck3Name })),
      eu4CountryLink(s.tag, s.eu4Name),
    ]),
  );
}

function dynastiesTable(dynasties) {
  return wikitable(
    [t('colCommonPage'), t('colCk3Type'), t('colEu4Names')],
    dynasties.map((d) => [
      dynastyLink(d.id, d.name),
      d.ck3Kind === 'house' ? t('house') : t('dynasty'),
      chips(d.eu4Names),
    ]),
  );
}

export async function render(root, params) {
  document.title = t('docTitle');
  const [states, dynasties] = await Promise.all([allStates(), allDynasties()]);

  const sortedStates = [...states].sort((a, b) => a.eu4Name.localeCompare(b.eu4Name, locale()));
  const sortedDynasties = [...dynasties].sort((a, b) => a.name.localeCompare(b.name, locale()));

  const intro = h('p', null, t('intro'));

  root.append(
    article(
      t('pageTitle'),
      { lead: intro },
      section(
        t('realmsCountries'),
        sortedStates.length
          ? statesTable(sortedStates)
          : h('p', { class: 'muted' }, t('noCommonCountry')),
        sortedStates.length ? null : notFoundNote(),
      ),
      section(
        t('dynastiesHouses'),
        sortedDynasties.length
          ? dynastiesTable(sortedDynasties)
          : h('p', { class: 'muted' }, t('noCommonDynasty')),
      ),
    ),
  );
}
