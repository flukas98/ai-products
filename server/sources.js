// Phase 2 input gathering: fetch the brand's public sources and extract facts the LLM may cite.
// Anything that cannot be fetched is reported as an "unavailable source" instead of being guessed.
import * as cheerio from 'cheerio';

const UA = 'Mozilla/5.0 (compatible; BrandContentStudio/1.0; +local research tool)';
const MAX_TEXT = 6000;

async function get(url, accept = 'text/html') {
  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept, 'accept-language': 'hr,en;q=0.8' },
    redirect: 'follow',
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { body: await res.text(), finalUrl: res.url, type: res.headers.get('content-type') || '' };
}

const norm = (u) => {
  if (!u) return '';
  const s = String(u).trim();
  if (!s) return '';
  if (/^@?[\w.]+$/.test(s) && !s.includes('.')) return `https://www.instagram.com/${s.replace(/^@/, '')}/`;
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
};

function hexColors(css) {
  const counts = new Map();
  for (const m of css.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    let h = m[1].toLowerCase();
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    counts.set(h, (counts.get(h) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([h, n]) => ({ hex: `#${h}`, count: n }));
}

function extractPage(html, url) {
  const $ = cheerio.load(html);
  const meta = (n) => $(`meta[name="${n}"]`).attr('content') || $(`meta[property="${n}"]`).attr('content') || '';
  $('script, style, noscript, svg, iframe').remove();
  const headings = [];
  $('h1, h2, h3').each((_, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (t && t.length < 140 && headings.length < 40) headings.push(t);
  });
  const text = $('main').text() || $('body').text();
  return {
    url,
    title: $('title').first().text().trim(),
    description: meta('description') || meta('og:description'),
    ogImage: meta('og:image'),
    themeColor: meta('theme-color'),
    siteName: meta('og:site_name'),
    headings,
    text: text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT),
    isShopify: /cdn\.shopify\.com|Shopify\.theme/i.test(html),
  };
}

async function cssColors(html, base) {
  const $ = cheerio.load(html);
  let css = $('style').text() + ' ' + $('[style]').map((_, el) => $(el).attr('style')).get().join(' ');
  const links = $('link[rel="stylesheet"]').map((_, el) => $(el).attr('href')).get().slice(0, 3);
  for (const href of links) {
    try { css += ' ' + (await get(new URL(href, base).href, 'text/css')).body.slice(0, 400_000); } catch { /* ignore */ }
  }
  return hexColors(css);
}

async function shopifyProducts(base) {
  try {
    const { body } = await get(new URL('/products.json?limit=30', base).href, 'application/json');
    const data = JSON.parse(body);
    return (data.products || []).map((p) => ({
      title: p.title,
      type: p.product_type,
      vendor: p.vendor,
      price: p.variants?.[0]?.price,
      url: new URL(`/products/${p.handle}`, base).href,
      tags: (p.tags || []).slice?.(0, 8),
    }));
  } catch {
    return null;
  }
}

/**
 * Gather all sources from the brief.
 * @returns {{pages:object[], products:object[], colors:object[], unavailable:{url:string,reason:string}[]}}
 */
export async function gatherSources(brief, onProgress = () => {}) {
  const urls = new Set();
  const add = (u) => { const n = norm(u); if (n) urls.add(n); };
  add(brief.website);
  add(brief.instagram);
  for (const u of brief.referenceLinks || []) add(u);
  for (const p of brief.products || []) add(p.url);

  const pages = [];
  const unavailable = [];
  let colors = [];
  let shopProducts = [];

  for (const url of [...urls].slice(0, 12)) {
    onProgress(`Reading ${url}`);
    try {
      const { body, finalUrl, type } = await get(url);
      if (!/html/i.test(type)) { unavailable.push({ url, reason: `Not an HTML page (${type})` }); continue; }
      const page = extractPage(body, finalUrl);
      if (/instagram\.com/i.test(finalUrl) && (/login/i.test(finalUrl) || page.text.length < 200)) {
        unavailable.push({ url, reason: 'Instagram requires login for automated access. Upload screenshots of recent posts instead.' });
        continue;
      }
      pages.push(page);
      const isMain = norm(brief.website) && new URL(url).host === new URL(norm(brief.website)).host;
      if (isMain && !colors.length) colors = await cssColors(body, finalUrl);
      if (isMain && page.isShopify && !shopProducts.length) {
        onProgress('Shopify store detected, reading product catalogue');
        shopProducts = (await shopifyProducts(finalUrl)) || [];
      }
    } catch (e) {
      unavailable.push({ url, reason: e.name === 'TimeoutError' ? 'Timed out' : e.message });
    }
  }
  return { pages, products: shopProducts, colors, unavailable };
}
