import './character.css';
import { query, sqlId } from '../db.js';
import { h, link, ckDate, ckYear, parseJson, card, stat, chips } from '../ui.js';

const SKILLS = ['Diplomatie', 'Martialité', 'Intendance', 'Intrigue', 'Érudition', 'Prouesse'];
const TIERS = ['Empire', 'Kingdom', 'Duchy', 'County', 'Barony'];
const TIER_FR = { Empire: 'Empire', Kingdom: 'Royaume', Duchy: 'Duché', County: 'Comté', Barony: 'Baronnie' };
const RESOURCES = [
  ['gold', 'Or'],
  ['prestige', 'Prestige'],
  ['piety', 'Piété'],
  ['dread', 'Terreur'],
  ['strength', 'Force militaire'],
];
const VASSAL_LIMIT = 30;

// "Y.M.D" -> [Y, M, D] as numbers; missing or invalid parts count as 0.
function dateParts(s) {
  const p = String(s ?? '').split('.').map(Number);
  return [p[0] || 0, p[1] || 0, p[2] || 0];
}

function compareDates(a, b) {
  const x = dateParts(a);
  const y = dateParts(b);
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] - y[i];
  }
  return 0;
}

function refList(refs) {
  return (Array.isArray(refs) ? refs : []).filter((r) => r && r.id != null);
}

function joinLinks(kind, refs) {
  const list = refList(refs);
  if (!list.length) return h('span', { class: 'muted' }, '—');
  return list.flatMap((r, i) => (i ? [', ', link(kind, r)] : [link(kind, r)]));
}

function familyRow(label, refs) {
  return [h('dt', null, label), h('dd', null, joinLinks('character', refs))];
}

function tierRank(tier) {
  const i = TIERS.indexOf(tier);
  return i === -1 ? TIERS.length : i;
}

function infoItem(label, node) {
  return h('span', { class: 'character-info-item' }, label, ' : ', node);
}

function skillRow(name, value) {
  return h(
    'div',
    { class: 'skill' },
    h('span', { class: 'skill-name' }, name, ' ', h('span', { class: 'skill-value muted' }, String(value))),
    h(
      'div',
      { class: 'skill-bar' },
      h('div', { class: 'skill-fill', style: `width: ${Math.min(100, (value / 30) * 100)}%` }),
    ),
  );
}

function memoryItem(m) {
  const parts = (Array.isArray(m.participants) ? m.participants : []).filter(Array.isArray);
  return h(
    'li',
    null,
    h('div', { class: 'timeline-date' }, ckDate(m.date)),
    h(
      'div',
      { class: 'timeline-body' },
      h('strong', null, m.type || '—'),
      parts.length
        ? h(
            'div',
            { class: 'timeline-participants' },
            parts.map((p, i) => [
              i ? ', ' : null,
              p[0] ? `${p[0]} : ` : null,
              link('character', p[1] || null),
            ]),
          )
        : null,
    ),
  );
}

function artifactTile(a) {
  const rarity = a.rarity ? String(a.rarity).toLowerCase() : '';
  const history = (Array.isArray(a.history) ? a.history : []).filter(Array.isArray);
  return h(
    'article',
    { class: 'artifact-tile', 'data-rarity': rarity },
    h('div', { class: 'artifact-name' }, a.name || '—'),
    h(
      'div',
      { class: 'artifact-meta' },
      a.type ? h('span', { class: 'badge' }, a.type) : null,
      a.rarity ? h('span', { class: 'badge artifact-rarity' }, a.rarity) : null,
    ),
    a.description ? h('p', { class: 'artifact-desc muted' }, a.description) : null,
    history.length
      ? h(
          'ol',
          { class: 'artifact-history' },
          history.map((e) =>
            h(
              'li',
              null,
              e[0] || '—',
              ' — ',
              ckDate(e[1]),
              ' — ',
              link('character', e[2] || null),
              ' → ',
              link('character', e[3] || null),
            ),
          ),
        )
      : null,
  );
}

export async function render(root, params) {
  const rows = await query(`SELECT * FROM characters WHERE id = ${sqlId(params.id)}`);
  const c = rows[0];
  if (!c) throw new Error('Personnage introuvable');

  const titleRefs = refList(c.titles);
  const titleIds = titleRefs.map((r) => sqlId(r.id));

  const [lineageRows, metaRows, tierRows] = await Promise.all([
    query(
      `SELECT l.*, p.name AS player FROM lineage l JOIN players p ON p.id = l.player_id WHERE l.character_id = ${sqlId(c.id)}`,
    ),
    c.dead ? Promise.resolve([]) : query('SELECT current_year FROM meta'),
    titleIds.length
      ? query(`SELECT id, tier FROM titles WHERE id IN (${titleIds.join(', ')})`)
      : Promise.resolve([]),
  ]);

  const lineage = lineageRows[0] || null;
  const cy = metaRows[0] ? Number(metaRows[0].current_year) : NaN;
  const currentYear = Number.isFinite(cy) ? cy : null;

  const birthYear = ckYear(c.birth);
  const endYear = c.dead ? ckYear(c.date) : currentYear;
  const age =
    Number.isFinite(birthYear) && Number.isFinite(endYear) ? endYear - birthYear : null;

  // Subtitle: birth, then death or age.
  const subParts = [`Né le ${ckDate(c.birth)}`];
  if (c.dead) {
    subParts.push(` — mort le ${ckDate(c.date)}`);
    if (age != null) subParts.push(` à ${age} ans`);
  } else if (age != null) {
    subParts.push(` — ${age} ans`);
  }

  const header = h(
    'div',
    { class: 'page-header' },
    h(
      'h1',
      null,
      c.name || '—',
      c.nick ? h('span', { class: 'character-nick' }, ` « ${c.nick} »`) : null,
    ),
    h('p', { class: 'subtitle' }, subParts.join('')),
    h(
      'p',
      { class: 'character-info' },
      infoItem('Dynastie', link('dynasty', c.house)),
      infoItem('Foi', link('faith', c.faith)),
      infoItem('Culture', link('culture', c.culture)),
      infoItem('Suzerain', link('character', c.liege)),
    ),
    lineage
      ? h(
          'p',
          null,
          h(
            'span',
            { class: 'badge character-played' },
            `Souverain joué — règne depuis ${ckDate(lineage.date)}`,
          ),
        )
      : null,
  );

  // Left column.
  const skills = Array.isArray(c.skills) ? c.skills : [];
  const skillsCard = card(
    'Compétences',
    h('div', { class: 'skills' }, SKILLS.map((name, i) => skillRow(name, Number(skills[i] ?? 0) || 0))),
  );

  const traitsCard = card('Traits', chips((c.traits || []).filter(Boolean)));

  const resources = RESOURCES.filter(([k]) => c[k] != null && Number.isFinite(Number(c[k]))).map(
    ([k, label]) => stat(label, Math.round(Number(c[k])).toLocaleString('fr-FR')),
  );
  const resourcesCard = card(
    'Ressources',
    resources.length ? h('div', { class: 'stats' }, resources) : h('span', { class: 'muted' }, '—'),
  );

  const languagesCard = card('Langues', chips((c.languages || []).filter(Boolean)));

  const deathCard = c.dead && c.reason ? card('Mort', h('p', null, c.reason)) : null;

  // Right column.
  const familyCard = card(
    'Famille',
    h(
      'dl',
      { class: 'family' },
      familyRow('Parents', c.parents),
      familyRow('Conjoints', c.spouses),
      familyRow('Anciens conjoints', c.former),
      familyRow('Enfants', c.children),
    ),
  );

  const tierById = new Map(tierRows.map((t) => [Number(t.id), t.tier || '']));
  const sortedTitles = titleRefs
    .map((r) => ({ ref: r, tier: tierById.get(Number(r.id)) || '' }))
    .sort((a, b) => tierRank(a.tier) - tierRank(b.tier));
  const titlesCard = sortedTitles.length
    ? card(
        'Titres',
        h(
          'ul',
          { class: 'character-list' },
          sortedTitles.map(({ ref, tier }) =>
            h(
              'li',
              null,
              tier
                ? h('span', { class: `badge tier-${tier.toLowerCase()}` }, TIER_FR[tier] ?? tier)
                : null,
              link('title', ref),
            ),
          ),
        ),
      )
    : null;

  const vassals = refList(c.vassals);
  const vassalsCard = vassals.length
    ? card(
        'Vassaux',
        h(
          'ul',
          { class: 'character-list' },
          vassals.slice(0, VASSAL_LIMIT).map((r) => h('li', null, link('character', r))),
        ),
        vassals.length > VASSAL_LIMIT
          ? h('p', { class: 'muted' }, `… et ${vassals.length - VASSAL_LIMIT} autres`)
          : null,
      )
    : null;

  const kills = refList(c.kills);
  const killsCard = kills.length
    ? card(
        'Victimes',
        h(
          'ul',
          { class: 'character-list' },
          kills.map((r) => h('li', null, link('character', r))),
        ),
      )
    : null;

  // Full width: memories timeline.
  const memories = parseJson(c.memories);
  const memoryList = (Array.isArray(memories) ? memories : [])
    .filter((m) => m && typeof m === 'object')
    .sort((a, b) => compareDates(a.date, b.date));
  const memoriesCard = memoryList.length
    ? card('Souvenirs', h('ol', { class: 'timeline' }, memoryList.map(memoryItem)))
    : null;

  // Full width: artifacts grid.
  const artifacts = parseJson(c.artifacts);
  const artifactList = (Array.isArray(artifacts) ? artifacts : []).filter(
    (a) => a && typeof a === 'object',
  );
  const artifactsCard = artifactList.length
    ? card('Artefacts', h('div', { class: 'grid artifact-grid' }, artifactList.map(artifactTile)))
    : null;

  const view = h(
    'div',
    { class: 'character-view' },
    header,
    h(
      'div',
      { class: 'two-col' },
      h('div', null, skillsCard, traitsCard, resourcesCard, languagesCard, deathCard),
      h('div', null, familyCard, titlesCard, vassalsCard, killsCard),
    ),
    memoriesCard,
    artifactsCard,
  );

  root.append(view);
  document.title = `${c.name} — Chronique`;
}
