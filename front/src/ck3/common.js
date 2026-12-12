// "Page commune" line shared by the CK3 views whose realm or dynasty also exists in EU4 (see core/world.js).
import { h } from '../core/ui.js';
import { makeT } from '../core/i18n.js';

const t = makeT({ fr: { label: 'Page commune : ' }, en: { label: 'Shared page: ' } });

// Runs a common-page lookup and builds its line from the result. Nothing is shown when the lookup finds no match;
// a failed lookup is logged and only drops the line, never the page.
export async function commonLine(lookup, build) {
  try {
    const found = await lookup;
    return found ? build(found) : null;
  } catch (err) {
    console.error(err);
    return null;
  }
}

// "Page commune : <link> — <note>" line, placed near the top of the article.
export function communeLine(link, note) {
  return h('p', { class: 'muted' }, t('label'), link, ` — ${note}`);
}
