// Self-check for 2027.html and the web build (web/): no page errors, the gift text lands where it should, a saved copy
// reopens with it, and on the web the show still loads when script mirrors fail.
// Usage: node check.mjs [screenshot-dir] [desktop|phone]
import { chromium, devices } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'node:http';

const shots = resolve(process.argv[2] || 'shots');
const phone = process.argv[3] === 'phone';
mkdirSync(shots, { recursive: true });
const file = 'file://' + resolve('2027.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GIFT = { to: '小满', note: '明年春天一起去看海' };

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-gpu'] });
const ctx = await browser.newContext(phone ? { ...devices['iPhone 14'], acceptDownloads: true } : { viewport: { width: 1280, height: 720 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.route((u) => !/^(file|data|blob):/.test(u.href), (r) => r.abort()); // the page must work with no network

const tag = phone ? 'phone' : 'desktop';
const snap = (name) => page.screenshot({ path: `${shots}/${tag}_${name}.png` });
// Land on second `t` of the show after letting it run `run` seconds from an earlier point (bursts need lead time).
const at = async (t, run = 0.35) => {
  await page.evaluate((x) => window.__FPV_PYRO__.jump(x), t - run);
  await sleep(run * 1000);
};

await page.goto(file);
await sleep(1500);
assert.equal(await page.textContent('#cover-to'), '新年快乐', 'cover falls back when no name is set');
await snap('00_cover');

await page.click('#btn-write-cover');
await page.fill('#gift-to', GIFT.to);
await page.fill('#gift-note', GIFT.note);
const [download] = await Promise.all([page.waitForEvent('download'), page.click('#btn-save')]);
const saved = `${shots}/${tag}_saved.html`;
await download.saveAs(saved);
await snap('01_editor');
await page.click('#editor button[type=submit]');
await sleep(400);
assert.equal(await page.evaluate(() => document.body.classList.contains('is-cover')), false, 'preview dismisses the cover');
assert.equal(await page.evaluate(() => window.__FPV_PYRO__.app.music.isPlaying), true, 'music starts with the show');

await at(6.0, 1.2); await snap('06_flight');
await at(12.2, 0.8); await snap('12_flight');
await at(13.55, 0.9); await snap('13_name_burst');
await at(14.8, 0.9); await snap('14_name');
await at(15.55, 0.5); await snap('15_name_falls');
await at(16.2, 0.7); await snap('16_ten');
assert.equal(await page.textContent('#sub-cn'), '这一年，谢谢有你', 'first countdown line is up at 16s');
assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('photo-montage')).display), 'none', 'the photo card and its frame are gone');
await at(18.1, 0.7); await snap('18_eight');
await at(21.0, 0.7); await snap('21_five');
await at(23.9, 0.7); await snap('24_two');
await at(24.85, 0.8); await snap('25_one_beams');
await at(26.4, 2.2); await snap('26_2027');
await at(28.3, 4.0); await snap('28_promise');
assert.equal(await page.textContent('#sub-cn'), GIFT.note, 'the closing line shows the typed note');

const copy = await ctx.newPage();
await copy.goto('file://' + saved);
await sleep(1200);
assert.equal(await copy.textContent('#cover-to'), `致 ${GIFT.to}`, 'the saved copy opens with the name');
assert.equal(await copy.isVisible('#btn-write-cover'), false, 'the saved copy has no "write one" link on its cover');
await copy.click('#btn-start');
await sleep(600);
assert.equal(await copy.isVisible('#btn-write'), false, 'the saved copy has no "write a wish" button in its dock');
assert.equal(await copy.isVisible('#btn-replay'), true, 'the saved copy keeps replay');
assert.equal(await page.isVisible('#btn-write'), true, 'the master page keeps its "write a wish" button');
await copy.screenshot({ path: `${shots}/${tag}_02_saved_playing.png` });

// On the web a gift is a link: name and line ride after "#", and whoever opens it gets no way to edit it.
const base = phone ? devices['iPhone 14'] : { viewport: { width: 1280, height: 720 } };
// The web build is a small page that asks jsDelivr mirrors for the script, then its own site.
assert.match(readFileSync('web/index.html', 'utf8'), /testingcf\.jsdelivr\.net/, 'the web build names its mirrors (run: node build.mjs <commit>)');
const appJs = readFileSync('web/app.js');
const server = createServer((req, res) => {
  const js = req.url.startsWith('/app.js');
  res.setHeader('content-type', js ? 'application/javascript; charset=utf-8' : 'text/html; charset=utf-8').end(js ? appJs : readFileSync('web/index.html'));
}).listen(0, '127.0.0.1');
// Stand in for the mirrors: each can answer, refuse, never answer, or answer late.
const mirrors = (ctx, plan = {}) =>
  ctx.route(/jsdelivr\.net/, async (r) => {
    const what = plan[new URL(r.request().url()).hostname.split('.')[0]];
    if (what === 'refuse') return r.abort();
    if (what === 'stall') return;
    if (what === 'late') await sleep(6500);
    await r.fulfill({ contentType: 'application/javascript; charset=utf-8', body: appJs }).catch(() => {});
  });
await new Promise((r) => server.once('listening', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const webCtx = await browser.newContext({ ...base, permissions: ['clipboard-read', 'clipboard-write'] });
await mirrors(webCtx);
const web = await webCtx.newPage();
web.on('pageerror', (e) => errors.push(e.message));
await web.goto(origin + '/');
await web.click('#btn-write-cover');
await web.fill('#gift-to', GIFT.to);
await web.fill('#gift-note', GIFT.note);
assert.equal(await web.textContent('#btn-save'), '复制链接', 'on the web the editor offers a link, not a file');
await web.click('#btn-save');
const link = await web.evaluate(() => navigator.clipboard.readText());
assert.match(link, new RegExp(`^${origin}/#[\\w-]+$`), 'the link is plain letters and digits');
for (const [kind, url] of [['as copied', link], ['with what a chat app adds', link.replace('/#', '/?from=singlemessage&isappinstalled=0#')]]) {
  const got = await webCtx.newPage();
  got.on('pageerror', (e) => errors.push(e.message));
  await got.goto(url);
  await sleep(1200);
  assert.equal(await got.textContent('#cover-to'), `致 ${GIFT.to}`, `link ${kind}: opens with the name`);
  assert.equal(await got.isVisible('#btn-write-cover'), false, `link ${kind}: no "write one" link on the cover`);
  assert.doesNotMatch(await got.evaluate(() => document.body.innerText + document.title), /吮指|cccwinp|by /i, `link ${kind}: nothing on screen names the original author`);
  await got.screenshot({ path: `${shots}/${tag}_05_link_cover.png` });
  await got.click('#btn-start');
  await sleep(600);
  assert.equal(await got.isVisible('#btn-write'), false, `link ${kind}: no "write a wish" button`);
  assert.equal(await got.evaluate(() => window.__FPV_PYRO__.app.gift.note), GIFT.note, `link ${kind}: carries the closing line`);
  await got.screenshot({ path: `${shots}/${tag}_05_link.png` });
  await got.close();
}

// A dead or stalled mirror must not stop the show, and a copy that arrives late must not start it twice.
for (const [kind, plan, wait, slow] of [
  ['first mirror refuses', { testingcf: 'refuse' }, 2500],
  ['mirrors refuse or stall, own site answers', { testingcf: 'refuse', gcore: 'stall', cdn: 'refuse' }, 7500, true],
  ['first mirror answers late', { testingcf: 'late' }, 9000, true],
]) {
  const c = await browser.newContext(base);
  await mirrors(c, plan);
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  if (slow) {
    await sleep(1000);
    assert.equal(await p.isVisible('#btn-start'), false, `${kind}: nothing to press while the script is on its way`);
    assert.equal(await p.isVisible('#needs-browser'), true, `${kind}: the waiting line shows meanwhile`);
  }
  await sleep(wait);
  assert.equal(await p.isVisible('#btn-start'), true, `${kind}: the show still loads`);
  assert.equal(await p.locator('canvas').count(), 1, `${kind}: it starts once`);
  await c.close();
}
server.close();

assert.deepEqual(errors, [], 'no page errors');

// A chat app's file preview shows the page without running it, and can drop what is set on <body>: it must say so, not sit black.
const savedHtml = readFileSync(saved, 'utf8');
assert.match(savedHtml, /Based on "flight-to-2027" by .*cccwinp[\s\S]*CC BY-NC-SA 4\.0/, 'every copy carries the source and licence notice');
for (const [kind, html] of [['kept', savedHtml], ['dropped', savedHtml.replace(/<body[^>]*>/, '<body>')]]) {
  const still = await (await browser.newContext({ ...base, javaScriptEnabled: false })).newPage();
  await still.setContent(html);
  await sleep(3200);
  for (const id of ['btn-write', 'btn-write-cover', 'btn-start', 'btn-replay', 'btn-mute']) assert.equal(await still.isVisible('#' + id), false, `no script, <body> settings ${kind}: #${id} is not offered`);
  assert.equal(await still.evaluate(() => getComputedStyle(document.getElementById('needs-browser')).opacity), '1', `no script, <body> settings ${kind}: says to open it in a browser`);
  await still.screenshot({ path: `${shots}/${tag}_03_no_script_body_${kind}.png` });
}

// A viewer that runs scripts but has no 3D gets the same notice with the reason.
const flatCtx = await browser.newContext(base);
await flatCtx.addInitScript(() => {
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    return /webgl/.test(kind) ? null : real.call(this, kind, ...rest);
  };
});
const flat = await flatCtx.newPage();
await flat.goto('file://' + saved);
await sleep(1200);
assert.equal(await flat.isVisible('#needs-browser'), true, 'no 3D: the notice shows');
assert.equal(await flat.isVisible('#btn-start'), false, 'no 3D: no dead start button');
assert.match(await flat.textContent('#needs-browser'), /WebGL/, 'no 3D: the reason is shown');
await flat.screenshot({ path: `${shots}/${tag}_04_no_3d.png` });
console.log(`ok (${tag})`, await page.evaluate(() => ({ sparks: window.__FPV_PYRO__.app.pyro.activeSparks, tier: window.__FPV_PYRO__.app._perfTier })));
await browser.close();
