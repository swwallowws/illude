// Checks what only a browser can show: opens the page in a throwaway headless Chrome (muted,
// its own profile, no microphone) served from this folder, and drives it through window.illude.
//
//   node tests/browser-check.mjs
//
// Exits 1 naming each failed check, 2 when Chrome can't be found or started.
// CHROME=/path/to/chrome picks the browser.

import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.glsl': 'text/plain' };

function serve() {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = join(root, path === '/' ? 'index.html' : path);
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const chrome = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
if (!chrome) {
  console.error('browser-check: no Chrome found (set CHROME=/path/to/chrome)');
  process.exit(2);
}

async function launch(extraFlags = []) {
  const profile = mkdtempSync(join(tmpdir(), 'illude-check-'));
  const proc = spawn(chrome, [
    '--headless=new', '--mute-audio', '--no-first-run', '--no-default-browser-check',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...extraFlags, 'about:blank',
  ], { stdio: 'ignore' });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 300; i++) {
    if (existsSync(portFile)) {
      const port = readFileSync(portFile, 'utf8').split('\n')[0].trim();
      if (port) return { proc, port, profile };
    }
    await sleep(100);
  }
  proc.kill();
  console.error("browser-check: Chrome didn't start");
  process.exit(2);
}

async function open(port, url) {
  const res = await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: 'PUT' });
  const ws = new WebSocket((await res.json()).webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  const send = (method, params = {}) => new Promise((r) => {
    pending.set(++id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
    return r.result.result.value;
  };
  const waitFor = async (expression, what) => {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(expression)) return;
      await sleep(100);
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  return { send, evaluate, waitFor, close: () => ws.close() };
}

const failures = [];
async function check(name, run) {
  try {
    await run();
    console.log(`ok: ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL: ${name}\n  ${error.message}`);
  }
}

const server = await serve();
const url = `http://127.0.0.1:${server.address().port}/`;
const browsers = [];

try {
  const chromeOn = await launch();
  browsers.push(chromeOn);
  const page = await open(chromeOn.port, url);
  await page.waitFor('window.illude?.renderer?.isRunning === true', 'the app to start');

  await check('the radial grating keeps turning on its own', async () => {
    const first = await page.evaluate('window.illude.renderer.params.phase');
    await sleep(500);
    const second = await page.evaluate('window.illude.renderer.params.phase');
    if (!(typeof first === 'number' && second > first)) {
      throw new Error(`phase went ${first} -> ${second}`);
    }
  });

  await check('the all-modes button shows the new shader’s modes after a switch', async () => {
    await page.evaluate("document.getElementById('toggle-all-modes').click()");
    const after = await page.evaluate("document.getElementById('toggle-all-modes').textContent");
    if (after !== 'ALL M') throw new Error(`after the click it says ${after}`);
    await page.evaluate("window.illude.switchShader('moire')");
    const label = await page.evaluate("document.getElementById('toggle-all-modes').textContent");
    if (label !== 'ALL A') throw new Error(`moiré starts with its audio params on but the button says ${label}`);
  });

  await check('the all-modes button follows single A/M clicks', async () => {
    await page.evaluate("window.illude.switchShader('radial')");
    await page.evaluate("document.querySelectorAll('.mode-toggle').forEach((b) => b.click())");
    const label = await page.evaluate("document.getElementById('toggle-all-modes').textContent");
    if (label !== 'ALL M') throw new Error(`every parameter is manual but the button says ${label}`);
  });

  await check('mixing after a window resize renders layers at the new size', async () => {
    const before = await page.evaluate('window.illude.canvas.width');
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1100, height: 700, deviceScaleFactor: 1, mobile: false,
    });
    // the resize has really happened (the canvas follows the window), mixing still off
    await page.waitFor(`window.illude.canvas.width !== ${before}`, 'the canvas to resize');
    await page.evaluate('window.illude.toggleMixing()');
    const sizes = await page.evaluate(
      'JSON.stringify({ layers: window.illude.renderer.layerSize, canvas: [window.illude.canvas.width, window.illude.canvas.height] })'
    );
    const { layers, canvas } = JSON.parse(sizes);
    if (JSON.stringify(layers) !== JSON.stringify(canvas)) {
      throw new Error(`layers are ${JSON.stringify(layers)}, the canvas is ${JSON.stringify(canvas)}`);
    }
  });

  await check('a moiré layer keeps sliding while mixed', async () => {
    await page.evaluate("window.illude.toggleLayer('moire')");
    const phi1 = `(() => {
      const r = window.illude.renderer;
      const layer = r.activeLayers.find((l) => l.shaderId === 'moire');
      return r.paramsForLayer(layer.params).phi1;
    })()`;
    const first = await page.evaluate(phi1);
    await sleep(500);
    const second = await page.evaluate(phi1);
    if (!(second > first)) throw new Error(`phi1 went ${first} -> ${second}`);
  });
  page.close();

  const chromeOff = await launch(['--disable-webgl', '--disable-3d-apis']);
  browsers.push(chromeOff);
  const blank = await open(chromeOff.port, url);
  await check('a page that cannot start says why', async () => {
    await blank.waitFor(
      "document.body.innerText.includes('Failed to load')",
      'the failure message'
    );
  });
  blank.close();
} finally {
  for (const { proc, profile } of browsers) {
    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  server.close();
}

if (failures.length) {
  console.log(`\n${failures.length} failed`);
  process.exit(1);
}
console.log('\nall checks passed');
