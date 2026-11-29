import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getCollection } from 'astro:content';
import { execSync } from 'node:child_process';
import { settings } from '../lib/settings';
import { getArticles, articleUrl, getLookbooks, lookbookUrl } from '../lib/content';

// Idea lists (Amazon lists, Walmart and Zazzle collections) have no date field, so their date is
// the day the file was first added to the site, read from git history. Lists added before this
// feed included them are left out, so only new lists reach the feed (and the Facebook page).
const LISTS_FROM = new Date('2026-11-30T00:00:00Z');

function addedDates(): Map<string, Date> {
  const out = new Map<string, Date>();
  try {
    const log = execSync(
      'git log --diff-filter=A --name-only --format=@%cI -- src/content/idealists',
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024 }
    );
    let when: Date | null = null;
    for (const line of log.split('\n')) {
      if (line.startsWith('@')) when = new Date(line.slice(1));
      else if (line.trim() && when) {
        const id = line.trim().split('/').pop()!.replace(/\.md$/, '');
        // git log lists newest first; keep overwriting so the oldest (first-added) date wins
        out.set(id, when);
      }
    }
  } catch {
    // no git history available: idea lists are simply left out of the feed
  }
  return out;
}

const disclosure = (store: string) =>
  store === 'Amazon'
    ? ' #affiliate As an Amazon Associate I earn from qualifying purchases.'
    : store === 'Zazzle'
      ? ''
      : ' #affiliate';

export async function GET(context: APIContext) {
  const articles = await getArticles();
  const lookbooks = await getLookbooks();
  const added = addedDates();
  const lists = (await getCollection('idealists', ({ data }) => !data.hidden))
    .map((l) => ({ l, date: added.get(l.id) }))
    .filter((x): x is { l: typeof x.l; date: Date } => !!x.date && x.date >= LISTS_FROM);

  const items = [
    ...articles.map((a) => ({
      title: a.data.title,
      description: a.data.excerpt || undefined,
      pubDate: a.data.date,
      link: articleUrl(a),
    })),
    ...lookbooks.map((b) => ({
      title: `Lookbook: ${b.data.title}`,
      description: b.data.excerpt || undefined,
      pubDate: b.data.date,
      link: lookbookUrl(b),
    })),
    ...lists.map(({ l, date }) => ({
      title:
        l.data.store === 'Zazzle'
          ? `New collection: ${l.data.title}`
          : `New ${l.data.store} finds: ${l.data.title}`,
      description:
        (l.data.store === 'Zazzle'
          ? `A new collection in my Zazzle store, Discover Art.`
          : `A fresh ${l.data.store} list of my picks: ${l.data.title}.`) + disclosure(l.data.store),
      pubDate: date,
      link: l.data.link,
    })),
  ].sort((a, b) => +b.pubDate - +a.pubDate);

  return rss({
    title: settings.title,
    description: settings.description,
    site: context.site!,
    items: items.slice(0, 50),
  });
}
