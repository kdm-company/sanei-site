#!/usr/bin/env node
// サイトを dist/ に組み立てる（wrangler.jsonc の build.command から、配信のたびに動く。2026-12-22 追加）。
//   - 今のページ・CSS・画像は、そのまま dist/ に写す
//   - content/column/<slug>.md から、記事ページ（/column/<slug>/）・コラム一覧（/column/）・sitemap を作る
//   - 記事が1本以上あるときだけ、フッターに「コラム」を足す（ヘッダーは変えない）
// 記事を足すときは content/column/<slug>.md を1つ足すだけでよい。見た目は会社概要のページの型を使う。
// 記事の頭（frontmatter）: title / date（YYYY-MM-DD）/ description / image（assets/photos/〜.webp）/ alt
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const DIR = path.join(ROOT, 'content', 'column');
const ORIGIN = 'https://sanei-barrel.jp';
const SUFFIX = '｜金属バレル加工の株式会社サンエイ（東大阪市）';
const SKIP = new Set(['.git', '.github', '.wrangler', '.claude', '.DS_Store', 'node_modules', 'dist', 'content', 'tools', 'scripts', '_worker.js', 'wrangler.jsonc', '.gitignore', '.assetsignore', 'README.md', '差し替え写真']);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const fail = (m) => { throw new Error(m); };
const dot = (d) => d.replace(/-/g, '.');

function inline(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(((?:https:\/\/|\/)[^)\s]*)\)/g, '<a href="$2">$1</a>');
}

/** 見出し（## / ###）・段落・箇条書きだけの簡単な Markdown */
function render(md) {
  return md.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const lines = b.split('\n').map((l) => l.trim());
    if (/^## /.test(lines[0]) && lines.length === 1) return `<h2>${inline(lines[0].slice(3))}</h2>`;
    if (/^### /.test(lines[0]) && lines.length === 1) return `<h3>${inline(lines[0].slice(4))}</h3>`;
    if (lines.every((l) => /^- /.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`;
    return `<p>${lines.map(inline).join('')}</p>`;
  }).join('\n');
}

export function readPost(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const name = path.basename(file);
  const slug = name.replace(/\.md$/, '');
  if (!/^[a-z0-9-]+$/.test(slug)) fail(`${name}: ファイル名は英小文字・数字・ハイフンにしてください`);
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) || fail(`${name}: 記事の頭（---）が読めません`);
  const meta = {};
  for (const l of m[1].split('\n')) { const kv = l.match(/^([\w-]+):\s*(.*)$/); if (kv) meta[kv[1]] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2'); }
  for (const k of ['title', 'date', 'description', 'image', 'alt']) if (!meta[k]) fail(`${name}: ${k} がありません`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.date)) fail(`${name}: date は YYYY-MM-DD にしてください`);
  if (!/^assets\/photos\/[\w-]+\.(webp|jpg)$/.test(meta.image) || !fs.existsSync(path.join(ROOT, meta.image))) fail(`${name}: 写真がありません（${meta.image}）`);
  const blocks = m[2].trim().split(/\n\s*\n/);
  if (/^#/.test(blocks[0])) fail(`${name}: 本文の最初は、見出しではなく導入の段落にしてください`);
  return { ...meta, slug, lead: blocks[0].replace(/\n/g, ''), body: blocks.slice(1).join('\n\n') };
}

/** 会社概要のページから、頭・ヘッダー・お問い合わせの帯・フッターを借りる（相対パスは / 始まりに直す） */
function template() {
  const html = read('company/index.html')
    .replace(/(href|src)="\.\.\/index\.html"/g, '$1="/"')
    .replace(/(href|src)="\.\.\//g, '$1="/')
    .replace(/ class="current"/g, ' class=""');
  const cut = (a, b) => {
    const i = html.indexOf(a); if (i < 0) fail(`company/index.html に「${a}」がありません`);
    const j = b ? html.indexOf(b, i) : html.length; if (j < 0) fail(`company/index.html に「${b}」がありません`);
    return html.slice(i, j);
  };
  const head = cut('<!doctype html>', '</head>')
    .replace(/<title>[\s\S]*?<\/title>/, '')
    .replace(/<meta name="description"[^>]*>/, '')
    .replace(/<link rel="canonical"[^>]*>/, '')
    .replace(/<meta property="og:(url|type|title|description|image|image:width|image:height|image:alt)"[^>]*>/g, '')
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '');
  const header = cut('<header class="header">', '</header>') + '</header>';
  const tail = cut('<section class="contactBannerSection">');
  return { head, header, tail };
}

function page(t, { title, description, url, image, alt, type, ld, body }) {
  const meta = `<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${url}"><meta property="og:url" content="${url}"><meta property="og:type" content="${type}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:image" content="${image}"><meta property="og:image:alt" content="${esc(alt)}"><link rel="stylesheet" href="/assets/column.css?v=1"><script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`;
  return t.head + meta + '</head><body class="subpage columnPage">' + t.header + '\n' + body + '\n' + t.tail;
}

const crumbs = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) });

function postPage(p, t, posts) {
  const url = `${ORIGIN}/column/${p.slug}/`;
  const others = posts.filter((o) => o.slug !== p.slug).slice(0, 3);
  const body = `<section class="pageHero columnHero"><div class="wrap"><span class="en">COLUMN</span><p class="columnDate"><time datetime="${p.date}">${dot(p.date)}</time></p><h1>${esc(p.title)}</h1><nav class="breadcrumb" aria-label="パンくずリスト"><a href="/">ホーム</a> / <a href="/column/">コラム</a> / <span>${esc(p.title)}</span></nav></div></section>
<article class="section columnArticle"><div class="columnBody">
<figure class="columnFigure"><img src="/${p.image}" alt="${esc(p.alt)}" width="1200" height="800"></figure>
<p class="columnLead">${inline(p.lead)}</p>
<div class="columnProse">
${render(p.body)}
</div>
<p class="columnBack"><a href="/column/">コラム一覧にもどる</a></p>
</div></article>
${others.length ? `<section class="section off columnMore"><div class="wrap"><h2 class="columnMoreTitle">ほかの記事</h2><div class="columnGrid">${others.map(card).join('')}</div></div></section>` : ''}`;
  return page(t, {
    title: p.title + SUFFIX, description: p.description, url, image: `${ORIGIN}/${p.image}`, alt: p.alt, type: 'article', body,
    ld: { '@context': 'https://schema.org', '@graph': [
      { '@type': 'BlogPosting', headline: p.title, description: p.description, image: `${ORIGIN}/${p.image}`, datePublished: p.date, dateModified: p.date, inLanguage: 'ja',
        author: { '@type': 'Organization', name: '株式会社サンエイ', url: `${ORIGIN}/` }, publisher: { '@type': 'Organization', name: '株式会社サンエイ', url: `${ORIGIN}/` }, mainEntityOfPage: url },
      crumbs([['ホーム', `${ORIGIN}/`], ['コラム', `${ORIGIN}/column/`], [p.title, url]]),
    ] },
  });
}

const card = (p) => `<a class="columnCard" href="/column/${p.slug}/"><span class="columnThumb"><img src="/${p.image}" alt="${esc(p.alt)}" width="1200" height="800" loading="lazy"></span><time datetime="${p.date}">${dot(p.date)}</time><h3>${esc(p.title)}</h3><p>${esc(p.description)}</p></a>`;

function listPage(t, posts) {
  const url = `${ORIGIN}/column/`;
  const description = '金属バレル加工の株式会社サンエイ（東大阪市）のコラム。バリ取り・スケール除去・脱脂・光沢仕上げなど、バレル加工の仕事を分かりやすくお伝えします。';
  const body = `<section class="pageHero"><div class="wrap"><span class="en">COLUMN</span><h1>コラム</h1><p>バレル加工の仕事や、加工前後の部品のこと、ご相談のときに知っておきたいことをお伝えします。</p><nav class="breadcrumb" aria-label="パンくずリスト"><a href="/">ホーム</a> / <span>コラム</span></nav></div></section>
<section class="section columnList"><div class="wrap"><div class="columnGrid">${posts.map(card).join('')}</div></div></section>`;
  return page(t, {
    title: 'コラム' + SUFFIX, description, url, image: `${ORIGIN}/assets/branding/ogp_1200x630.jpg`, alt: '株式会社サンエイ 金属バレル加工・表面処理加工', type: 'website', body,
    ld: { '@context': 'https://schema.org', '@graph': [crumbs([['ホーム', `${ORIGIN}/`], ['コラム', url]])] },
  });
}

/** dist/ の HTML のフッターの OTHER 欄に「コラム」を足す */
function addFooterLink(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) { if (f.name !== 'assets') addFooterLink(p); continue; }
    if (!f.name.endsWith('.html')) continue;
    const html = fs.readFileSync(p, 'utf8');
    const out = html.replace(/(<strong>OTHER<\/strong>)(?![\s\S]*?href="\/column\/")/, '$1<a href="/column/">コラム</a>');
    if (out !== html) fs.writeFileSync(p, out);
  }
}

export function build() {
  const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.md')) : [];
  const posts = files.map((f) => readPost(path.join(DIR, f))).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.slug < b.slug ? 1 : -1));
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST);
  for (const f of fs.readdirSync(ROOT)) {
    if (SKIP.has(f) || f.startsWith('.')) continue;
    fs.cpSync(path.join(ROOT, f), path.join(DIST, f), { recursive: true });
  }
  if (posts.length) {
    const t = template();
    fs.mkdirSync(path.join(DIST, 'column'), { recursive: true });
    for (const p of posts) {
      fs.mkdirSync(path.join(DIST, 'column', p.slug), { recursive: true });
      fs.writeFileSync(path.join(DIST, 'column', p.slug, 'index.html'), postPage(p, t, posts));
    }
    fs.writeFileSync(path.join(DIST, 'column', 'index.html'), listPage(t, posts));
    addFooterLink(DIST);
    const urls = [`  <url><loc>${ORIGIN}/column/</loc><lastmod>${posts[0].date}</lastmod></url>\n`, ...posts.map((p) => `  <url><loc>${ORIGIN}/column/${p.slug}/</loc><lastmod>${p.date}</lastmod></url>\n`)].join('');
    fs.writeFileSync(path.join(DIST, 'sitemap.xml'), read('sitemap.xml').replace('</urlset>', () => urls + '</urlset>'));
  }
  console.log(`組み立てました：dist/（記事 ${posts.length}本）`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build();
