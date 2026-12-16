import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { dirname, extname, resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'dist-cloudflare');
const oldBase = 'https://petruandines.github.io/cleaning-services';
const newBase = 'https://petruandines.com';
const oldApi = 'https://petru-ines-portal-api.petruandines.workers.dev';
const newApi = 'https://api.petruandines.com';
const textTypes = new Set(['.html','.css','.js','.mjs','.json','.txt','.xml','.webmanifest','.svg']);
const files = execFileSync('git', ['ls-files', '-z'], {cwd:root, encoding:'utf8'}).split('\0').filter(Boolean);
const included = files.filter(path => {
  if (path.split('/').some(part => part.startsWith('.'))) return false;
  if (/^(docs|scripts|node_modules|portal-v2-backend|portal-v2-frontend)\//.test(path)) return false;
  if (/\/(test|tests|src)\//.test(path) || /(^|\/)(README[^/]*|package[^/]*)$/.test(path)) return false;
  return !['.md','.yml','.yaml','.sql'].includes(extname(path));
});
// Analytics is opt-in for indexable, canonical public pages in the sitemap.
const sitemap = readFileSync(join(root, 'sitemap.xml'), 'utf8');
const analyticsRoutes = new Set([...sitemap.matchAll(/<loc>https:\/\/petruandines\.com(\/[^<]*)<\/loc>/g)].map(m => m[1]));
analyticsRoutes.add('/confidentialitate/');
const privateAnalytics = /(?:^|\/)(?:portal|portal-v2[^/]*|admin|login|account|projects?|actualizare|vector-studio|catalog)(?:\/|$)/i;
const analyticsPages = new Set();
rmSync(out, {recursive:true, force:true});
mkdirSync(out, {recursive:true});
for (const path of included) {
  const source = join(root, path), dest = join(out, path);
  if (statSync(source).size > 25 * 1024 * 1024) throw new Error('Pages asset exceeds 25 MiB: ' + path);
  mkdirSync(dirname(dest), {recursive:true});
  let data = readFileSync(source);
  if (textTypes.has(extname(path))) {
    let text = data.toString('utf8')
      .replaceAll(oldBase, newBase)
      .replaceAll('/cleaning-services/', '/')
      .replaceAll(oldApi, newApi);
    if (path === 'portal/app.js') {
      // Keep the authentication popup on the canonical portal origin. Safari/iPadOS
      // may sever window.opener for a cross-origin popup; the local page talks to
      // api.petruandines.com over the narrowly allowlisted CORS auth surface.
      const loginOpen = "window.open(API + '/login.html?state=' + loginState, 'petru-ines-login'";
      const localLoginOpen = "window.open('/portal/login.html?state=' + loginState, 'petru-ines-login'";
      if (!text.includes(loginOpen)) throw new Error('Portal login popup source changed');
      text = text.replace(loginOpen, localLoginOpen);

      const loginOriginCheck = "if (!ready() || event.origin !== API || !loginWindow || event.source !== loginWindow ||";
      const localLoginOriginCheck = "if (!ready() || event.origin !== window.location.origin || !loginWindow || event.source !== loginWindow ||";
      if (!text.includes(loginOriginCheck)) throw new Error('Portal login origin guard changed');
      text = text.replace(loginOriginCheck, localLoginOriginCheck);

      // Account creation remains on the API host for now and keeps its explicit
      // return-origin parameter and exact postMessage origin checks.
      const accountNeedle = " + accountState, 'petru-ines-account";
      if (!text.includes(accountNeedle)) throw new Error('Portal account popup source changed');
      text = text.replace(accountNeedle,
        " + accountState + '&portal_origin=' + encodeURIComponent(window.location.origin), 'petru-ines-account");
    }
    if (path.endsWith('.html')) {
      const route = path === 'index.html' ? '/' : path.endsWith('/index.html') ? '/' + path.slice(0,-10) : '/' + path;
      const isPublicAnalytics = analyticsRoutes.has(route) && !privateAnalytics.test(route) &&
        !/<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(text);
      if (isPublicAnalytics) {
        const canonical = text.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)/i);
        if (!canonical || canonical[1] !== newBase + route) throw new Error('Analytics public canonical mismatch: '+path);
        if (!/<\/head>/i.test(text) || !/<\/body>/i.test(text)) throw new Error('Analytics document structure missing: '+path);
        if (/googletagmanager\.com|google-analytics\.com\/(?:g\/collect|analytics\.js)|pi-analytics\.js/i.test(text)) throw new Error('Duplicate analytics source: '+path);
        const english = /<html\b[^>]*lang=["']en\b/i.test(text);
        text = text.replace(/<\/head>/i, '<link rel="stylesheet" href="/assets/css/pi-analytics.css?v=2"><script defer src="/assets/js/pi-analytics.js?v=3"></script>\n</head>');
        text = text.replace(/<\/body>/i, '<div class="pi-privacy-links"><a href="/confidentialitate/'+(english?'#english':'')+'">'+(english?'Privacy &amp; cookies':'Confidențialitate și cookie-uri')+'</a><button type="button" id="pi-consent-preferences" hidden>'+(english?'Cookie preferences':'Preferințe cookie-uri')+'</button></div>\n</body>');
        analyticsPages.add(path);
      } else if (privateAnalytics.test(route) && /pi-analytics\.js|googletagmanager\.com|google-analytics\.com\/(?:g\/collect|analytics\.js)/i.test(text)) {
        throw new Error('Analytics on private/excluded page: '+path);
      }
    }
    data = Buffer.from(text);
  }
  writeFileSync(dest, data);
}
for (const route of analyticsRoutes) {
  if (privateAnalytics.test(route)) continue;
  const path = route === '/' ? 'index.html' : route.endsWith('/') ? route.slice(1)+'index.html' : route.slice(1);
  if (!analyticsPages.has(path)) throw new Error('Sitemap public page not instrumented: '+path);
  // Every canonical public page must expose the documented interventions in its navigation.
  const html = readFileSync(join(out, path), 'utf8');
  const navs = [...html.matchAll(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi)].map(m => m[0]);
  if (!navs.some(nav => /<a\b[^>]*href=["']\/interventii\/["'][^>]*>\s*Intervenții\s*<\/a>/i.test(nav))) {
    throw new Error('Public navigation missing Intervenții: ' + path);
  }
}
console.log('Analytics:', analyticsPages.size, 'canonical public pages; consent-gated; private routes excluded.');
writeFileSync(join(out, '_redirects'), [
  '/black-riday /black-friday/ 301',
  '/black-riday/ /black-friday/ 301',
  '/black-clean-week /black-friday/ 301',
  '/black-clean-week/ /black-friday/ 301',
  '/black-clean-week/index.html /black-friday/ 301',
  '/cleaning-services / 301',
  '/cleaning-services/* /:splat 301',
  '/portal-v2-frontend /portal/ 301',
  '/portal-v2-frontend/* /portal/:splat 301',
  '',
].join('\n'));
// HTML must never be served from a previously stored browser copy. Cloudflare
// Pages exposes directory index files at clean URLs such as /black-friday/,
// which must be listed explicitly in addition to the *.html rule.
const publicIndexRoutes = [...new Set(included
  .filter(path => path.endsWith('/index.html') && !path.startsWith('portal/'))
  .map(path => '/' + path.slice(0, -'index.html'.length)))].sort();
const htmlRouteHeaders = ['/', ...publicIndexRoutes]
  .flatMap(path => [
    path,
    '  Cache-Control: no-store, no-cache, max-age=0, must-revalidate',
    '  Pragma: no-cache',
    '  Expires: 0',
  ]);
const headerRuleCount = 1 + 1 + 1 + publicIndexRoutes.length + 1 + 3 + 1 + 1;
if (headerRuleCount > 100) throw new Error('Cloudflare Pages _headers rule limit exceeded');
writeFileSync(join(out, '_headers'), [
  '/*',
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: strict-origin-when-cross-origin',
  '/*.html',
  '  Cache-Control: no-store, no-cache, max-age=0, must-revalidate',
  '  Pragma: no-cache',
  '  Expires: 0',
  ...htmlRouteHeaders,
  // Opt-in one-time recovery URL for browsers holding an old copy of the
  // homepage. Only the HTTP cache is cleared: never cookies or storage.
  '/actualizare/*',
  '  Cache-Control: no-store',
  '  Clear-Site-Data: "cache"',
  // Revalidate mutable CSS/JS at every request, without making image
  // downloads unnecessarily expensive. Pages uses ETags for 304 responses.
  '/*.css',
  '  Cache-Control: no-cache, max-age=0, must-revalidate',
  '/*.js',
  '  Cache-Control: no-cache, max-age=0, must-revalidate',
  // Main public-site script includes campaign dates. Do not reuse a stale copy.
  '/assets/js/main.js',
  '  Cache-Control: no-store, no-cache, max-age=0, must-revalidate',
  '  Pragma: no-cache',
  '  Expires: 0',
  '/*.mjs',
  '  Cache-Control: no-cache, max-age=0, must-revalidate',
  '/portal/*',
  '  Cache-Control: no-store',
  '  X-Robots-Tag: noindex, nofollow',
  '  X-Frame-Options: DENY',
  '',
].join('\n'));

// This deployment is intentionally static-only: do not emit _worker.js or _routes.json.
// Host aliases are redirected at Cloudflare account level through Bulk Redirects.

// Verify that all local HTML links/assets resolve in the actual upload folder.
const broken = [];
for (const path of included.filter(p => p.endsWith('.html'))) {
  const text = readFileSync(join(out, path), 'utf8');
  for (const match of text.matchAll(/(?:href|src)\s*=\s*["']([^"']+)["']/g)) {
    const raw = match[1];
    if (/^(?:#|data:|mailto:|tel:|javascript:)/.test(raw)) continue;
    const url = new URL(raw.replaceAll('&amp;', '&'), newBase + '/' + path);
    if (url.origin !== newBase) continue;
    const target = join(out, decodeURIComponent(url.pathname));
    if (!existsSync(target) && !existsSync(target + '.html') && !existsSync(join(target, 'index.html'))) broken.push(path + ' -> ' + raw);
  }
}
if (existsSync(join(out, '_worker.js')) || existsSync(join(out, '_routes.json'))) {
  throw new Error('Static Pages build must not contain _worker.js or _routes.json');
}
// Keep all private portal HTML out of search results; fail a deployment if this regresses.
const privatePortalPages = included.filter(path => path.startsWith('portal/') && path.endsWith('.html'));
for (const path of privatePortalPages) {
  const html = readFileSync(join(out, path), 'utf8');
  if (!/<meta\s+name=["']robots["']\s+content=["']noindex\b/i.test(html)) {
    throw new Error('Private portal page missing noindex: ' + path);
  }
}
const portalIndex = readFileSync(join(out, 'portal/index.html'), 'utf8');
const portalConfig = readFileSync(join(out, 'portal/config.js'), 'utf8');
const portalApp = readFileSync(join(out, 'portal/app.js'), 'utf8');
const portalLogin = readFileSync(join(out, 'portal/login.html'), 'utf8');
if (!portalIndex.includes(`connect-src ${newApi}`)) throw new Error('Portal CSP does not use custom API domain');
if (!portalConfig.includes(newApi)) throw new Error('Portal config does not use custom API domain');
if (portalIndex.includes(oldApi) || portalConfig.includes(oldApi)) throw new Error('Legacy workers.dev API leaked into portal build');
if (!portalApp.includes("window.open('/portal/login.html?state=' + loginState")) throw new Error('Portal does not use same-origin login');
if (portalApp.includes("API + '/login.html?state=' + loginState")) throw new Error('Cross-origin login popup leaked into build');
if (!portalApp.includes('event.origin !== window.location.origin || !loginWindow')) throw new Error('Same-origin login message guard missing');
if (!portalLogin.includes('login.js') || !portalLogin.includes('login.css')) throw new Error('Portal login assets missing');
if (broken.length) throw new Error('Broken local links:\n' + broken.join('\n'));
console.log('Cloudflare build:', included.length, 'public files; static-only deployment; same-origin portal login verified.');