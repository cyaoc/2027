// Bundle the whole show (code, styles, music, skyline) into one file: 2027.html
// For the web also web/index.html (a small page) + web/app.js (everything else), so the heavy part can come from jsDelivr,
// which reaches phones in mainland China far faster than GitHub Pages does.
// Usage: node build.mjs [commit of the published repo that holds this app.js]
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

// In CI this is the repository being published, so a fork serves its own copy.
const REPO = 'gh/' + (process.env.GITHUB_REPOSITORY || 'cyaoc/2027');
const commit = process.argv[2];

const out = await build({
  entryPoints: ['js/main.js'],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  legalComments: 'none',
  alias: { three: './vendor/three/three.module.min.js', 'three/addons': './vendor/three/examples/jsm' },
  loader: { '.mp3': 'dataurl', '.jpg': 'dataurl' },
  // On the web the script is asked from several mirrors and can arrive more than once: only the first copy runs.
  banner: { js: '/* Based on "flight-to-2027" by 吮指原味小p (cccwinp), https://github.com/cccwinp/flight-to-2027 - CC BY-NC-SA 4.0 */\nif(!window.__ny2027){window.__ny2027=1;' },
  footer: { js: '}' },
});
const js = out.outputFiles[0].text;
// An inline script must not contain these, or the HTML parser ends or mis-reads the script early.
if (/<\/script/i.test(js) || js.includes('<!--')) throw new Error('bundle contains </script or <!--');

const css = readFileSync('css/style.css', 'utf8');
const page = readFileSync('index.html', 'utf8').replace('<!--CSS-->', () => `<style>${css}</style>`);
const html = page.replace('<!--JS-->', () => `<script>${js}</script>`);
writeFileSync('2027.html', html);
console.log(`2027.html ${(html.length / 1048576).toFixed(2)} MB`);

// Any one mirror stalls now and then: on an error, or after 5 s without the script running, the next is started as well.
// The last address is the page's own site. A pinned commit keeps every mirror on exactly this build.
const urls = [...(commit ? ['testingcf', 'gcore', 'cdn'].map((h) => `https://${h}.jsdelivr.net/${REPO}@${commit}/app.js`) : []), 'app.js'];
const loader = `<script>(function(){var u=${JSON.stringify(urls)},i=0,t;(function next(){clearTimeout(t);if(window.__ny2027||i>=u.length)return;var s=document.createElement('script');s.src=u[i++];s.onerror=next;document.head.appendChild(s);t=setTimeout(next,5000)})()})()</script>`;
const shell = page.replace('<!--JS-->', () => loader);
mkdirSync('web', { recursive: true });
writeFileSync('web/app.js', js);
writeFileSync('web/index.html', shell);
console.log(`web/index.html ${(shell.length / 1024).toFixed(1)} KB + web/app.js ${(js.length / 1048576).toFixed(2)} MB, mirrors: ${urls.length - 1}`);
