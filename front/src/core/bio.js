// Biographies written by an LLM for character pages: prompt, response parsing, Markdown rendering,
// storage through the launcher, and the "Récit biographique" section of a page.
import './bio.css';
import { h, link, section, loading, errorBox } from './ui.js';
import { isLauncher, postApi } from './launcher.js';
import { loadLlmSettings, llmConfigured, complete } from './llm.js';

export const SYSTEM_PROMPT = `You are an encyclopedia writer. You write the biographical article of a character from a Crusader Kings III or Europa Universalis IV campaign, in the style of Wikipedia: neutral and factual tone, past tense, third person. The goal is to chronicle an alternate history built from players' campaigns. You write the article twice: once in English, then once in French.

Rules:
1. Base the article on the facts of the JSON fact sheet. You may embellish some events to make the narrative flow, but stay faithful to the facts described: never contradict them, and never change dates, places, relationships or outcomes.
2. You may interpret traits and skills (for example "known for his cruelty").
3. If a piece of information is missing, do not mention it, and do not point out that it is missing.
4. If the fact sheet holds Crusader Kings III and Europa Universalis IV information that disagree, put the line {{controversy}} alone at the very top of the article, and present the diverging versions neutrally.
5. Structure: one introductory paragraph, then "##" sections chosen among: Early life, Reign, Wars and conflicts, Family and descendants, Personality, Death and legacy (in French: Jeunesse, Règne, Guerres et conflits, Famille et descendance, Personnalité, Mort et héritage). Keep only the sections you have material for.
6. Length: 300 to 700 words per language, depending on how rich the fact sheet is.
7. When you mention a person or a title of the fact sheet, write [[character:ID|Name]] or [[title:ID|Name]] with its ID from the fact sheet. Keep personal names as written in the fact sheet; you may translate title names in the label.
8. Answer only in Markdown (paragraphs, ##, bold, italics). No tables, no infobox, no preamble.

Output format: exactly two blocks in this order, each starting with its marker alone on a line:
<!-- lang:en -->
(the English article)
<!-- lang:fr -->
(the French article)`;

// User message: the fact sheet as a fenced JSON block.
export function buildUserPrompt(facts) {
  return (
    'Write the biographical article of this character from the following fact sheet:\n\n```json\n' +
    JSON.stringify(facts, null, 2) +
    '\n```'
  );
}

const MARKER_RE = /<!--\s*lang:(en|fr)\s*-->/gi;
const CONTROVERSY_RE = /^\{\{\s*controversy\s*\}\}$/i;

// Removes a {{controversy}} line when it is the first non-empty line of a block.
function stripControversy(block) {
  const lines = block.split('\n');
  const index = lines.findIndex((line) => line.trim() !== '');
  if (index === -1 || !CONTROVERSY_RE.test(lines[index].trim())) {
    return { text: block.trim(), found: false };
  }
  lines.splice(index, 1);
  return { text: lines.join('\n').trim(), found: true };
}

// Splits the answer on the language markers. Without any marker, the whole answer is used for both languages.
// A language whose marker is missing is ''.
export function parseBioResponse(text) {
  const source = String(text ?? '');
  const raw = { en: '', fr: '' };
  const markers = [...source.matchAll(MARKER_RE)];

  if (markers.length === 0) {
    raw.en = source;
    raw.fr = source;
  } else {
    markers.forEach((marker, index) => {
      const start = marker.index + marker[0].length;
      const end = index + 1 < markers.length ? markers[index + 1].index : source.length;
      raw[marker[1].toLowerCase()] = source.slice(start, end);
    });
  }

  let controversy = false;
  const out = {};
  for (const lang of ['en', 'fr']) {
    const { text: body, found } = stripControversy(raw[lang]);
    out[lang] = body;
    if (found) controversy = true;
  }
  return { text: out, controversy };
}

// FNV-1a 32-bit hash of the JSON of the facts, as 8 hex digits (UTF-8 bytes; no crypto.subtle).
export function factsHash(facts) {
  const bytes = new TextEncoder().encode(JSON.stringify(facts) ?? '');
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

const LINKABLE_KINDS = new Set(['character', 'title']);
// Groups: 1 kind, 2 id, 3 label of [[kind:ID|Label]]; 4 bold; 5 italic; 6 underscore italic.
const INLINE_RE =
  /\[\[([a-z]+):([^\]|]+)(?:\|([^\]]*))?\]\]|\*\*([^*]+?)\*\*|\*([^*\n]+?)\*|(?<![\p{L}\p{N}_])_([^_\n]+?)_(?![\p{L}\p{N}_])/giu;

// Inline Markdown and bio links to DOM nodes.
function inlineNodes(text) {
  const nodes = [];
  let last = 0;
  for (const match of text.matchAll(INLINE_RE)) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const [whole, kind, ref, label, bold, italic, underscored] = match;
    if (kind !== undefined) {
      const kindName = kind.toLowerCase();
      const id = Number(ref.trim());
      const name = (label ?? '').trim() || ref.trim();
      if (LINKABLE_KINDS.has(kindName) && Number.isFinite(id)) {
        nodes.push(link(kindName, { id, name }));
      } else {
        nodes.push(name);
      }
    } else if (bold !== undefined) {
      nodes.push(h('strong', null, inlineNodes(bold)));
    } else if (italic !== undefined) {
      nodes.push(h('em', null, inlineNodes(italic)));
    } else if (underscored !== undefined) {
      nodes.push(h('em', null, inlineNodes(underscored)));
    }
    last = match.index + whole.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

// Markdown subset (paragraphs, ##, ###, bold, italics, bio links) as DOM nodes. Never uses innerHTML.
export function renderMarkdown(md) {
  const nodes = [];
  let paragraph = [];
  const flush = () => {
    if (paragraph.length === 0) return;
    nodes.push(h('p', null, inlineNodes(paragraph.join(' '))));
    paragraph = [];
  };

  for (const raw of String(md ?? '').split('\n')) {
    const line = raw.trim();
    if (line === '') {
      flush();
    } else if (line.startsWith('### ')) {
      flush();
      nodes.push(h('h4', null, inlineNodes(line.slice(4).trim())));
    } else if (line.startsWith('## ')) {
      flush();
      nodes.push(h('h3', null, inlineNodes(line.slice(3).trim())));
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return nodes;
}

// Stored bio of an entity, or null when there is none (404, static site, non-JSON answer, parse error).
export async function loadBio(game, kind, id) {
  try {
    const response = await fetch(`data/bios/${game}/${kind}/${id}.json`, { cache: 'no-store' });
    if (!response.ok) return null;
    if (!(response.headers.get('content-type') ?? '').includes('application/json')) return null;
    return await response.json();
  } catch {
    return null;
  }
}

// Stores the bio through the launcher. Throws with the server's message.
export function saveBio(game, kind, id, bio) {
  return postApi('bios', { game, kind, id, bio });
}

const LANG_KEY = 'chronique.bioLang';
const LANGS = ['fr', 'en'];
const LANG_LABEL = { fr: 'Français', en: 'English' };
const CONTROVERSY_TEXT = {
  fr: "La neutralité ou l'exactitude de cet article est contestée : les sources de Crusader Kings III et d'Europa Universalis IV divergent.",
  en: 'The neutrality or factual accuracy of this article is disputed: the Crusader Kings III and Europa Universalis IV sources disagree.',
};

function readLang() {
  try {
    return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'fr';
  } catch {
    return 'fr';
  }
}

function writeLang(lang) {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // Storage unavailable: the choice is simply not remembered.
  }
}

function dateLabel(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso ?? '');
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

function notConfiguredNote() {
  return h(
    'p',
    { class: 'bio-notice' },
    "Configurez d'abord un fournisseur IA dans la page ",
    h('a', { href: '#/sauvegardes' }, 'Sauvegardes'),
    '.',
  );
}

// Body of the section when there is no bio yet (launcher only).
function renderEmpty(body, ctx, notes = []) {
  body.replaceChildren(
    ...notes,
    h('p', { class: 'muted' }, 'Aucune biographie rédigée pour ce personnage.'),
    h(
      'button',
      { type: 'button', class: 'bio-button', onclick: () => onGenerate(body, ctx, null) },
      'Générer la biographie',
    ),
  );
}

// Body of the section with a stored bio: language toggle, controversy banner, text, footer.
function renderBio(body, bio, ctx, { notes = [], lang = readLang() } = {}) {
  const text = bio.text?.[lang] ?? '';

  const toolbar = h(
    'div',
    { class: 'bio-toolbar', role: 'group', 'aria-label': 'Langue de la biographie' },
    LANGS.map((code) =>
      h(
        'button',
        {
          type: 'button',
          class: code === lang ? 'bio-lang is-active' : 'bio-lang',
          'aria-pressed': String(code === lang),
          onclick: () => {
            writeLang(code);
            renderBio(body, bio, ctx, { lang: code });
          },
        },
        LANG_LABEL[code],
      ),
    ),
  );

  const banner = bio.controversy
    ? h('div', { class: 'bio-controversy', role: 'note' }, CONTROVERSY_TEXT[lang])
    : null;

  const content = text
    ? h('div', { class: 'bio-text' }, renderMarkdown(text))
    : h('p', { class: 'muted' }, 'Pas de texte dans cette langue.');

  const footer = h(
    'p',
    { class: 'bio-footer muted' },
    `Texte généré par IA (${bio.model || bio.provider || 'modèle inconnu'}, ${dateLabel(bio.generated_at)}). `,
    isLauncher()
      ? h(
          'button',
          {
            type: 'button',
            class: 'bio-button bio-button-small',
            onclick: () => {
              if (!window.confirm('Remplacer la biographie actuelle ?')) return;
              onGenerate(body, ctx, bio);
            },
          },
          'Régénérer',
        )
      : null,
  );

  body.replaceChildren(...notes, toolbar, banner, content, footer);
}

// Asks the LLM for a bio, stores it, then shows it. On failure shows the error next to the previous state.
async function onGenerate(body, ctx, existing) {
  const fallback = (notes) =>
    existing ? renderBio(body, existing, ctx, { notes }) : renderEmpty(body, ctx, notes);

  const settings = loadLlmSettings();
  if (!llmConfigured(settings)) {
    fallback([notConfiguredNote()]);
    return;
  }

  body.replaceChildren(
    h('button', { type: 'button', class: 'bio-button', disabled: true }, 'Rédaction en cours…'),
  );
  try {
    const facts = await ctx.buildFacts();
    const raw = await complete(settings, { system: SYSTEM_PROMPT, user: buildUserPrompt(facts) });
    const parsed = parseBioResponse(raw);
    const bio = {
      version: 1,
      game: ctx.game,
      kind: ctx.kind,
      id: ctx.id,
      generated_at: new Date().toISOString(),
      provider: settings.provider,
      model: settings.model,
      facts_hash: factsHash(facts),
      controversy: parsed.controversy,
      text: parsed.text,
    };
    await saveBio(ctx.game, ctx.kind, ctx.id, bio);
    renderBio(body, bio, ctx);
  } catch (err) {
    fallback([errorBox(err)]);
  }
}

// The "Récit biographique" section of an entity page. Pass `bio` when the page already loaded it
// (loadBio), so a missing bio outside the launcher gives null and the section never enters the table
// of contents. Without `bio`, the section is returned at once, filled asynchronously, and removed when empty.
export function bioSection({ game, kind, id, buildFacts, bio }) {
  if (bio === null && !isLauncher()) return null;
  const ctx = { game, kind, id, buildFacts };
  const body = h('div', { class: 'bio-body' }, loading());
  const node = section('Récit biographique', body);
  node.classList.add('bio-section');

  const fill = (stored) => {
    if (stored) {
      renderBio(body, stored, ctx);
    } else if (isLauncher()) {
      renderEmpty(body, ctx);
    } else {
      node.remove();
    }
  };
  if (bio !== undefined) fill(bio);
  else loadBio(game, kind, id).then(fill);
  return node;
}
