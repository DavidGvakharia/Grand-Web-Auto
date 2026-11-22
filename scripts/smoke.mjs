import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const webgpu = process.argv.includes('--webgpu');
const suppliedUrl = process.argv.find((arg) => arg.startsWith('http'));
const chromePath = process.env.CHROME_PATH ?? ({
  win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  linux: 'google-chrome',
}[process.platform] ?? 'chromium');
await fs.mkdir('.local', { recursive: true });
const temporary = await fs.realpath(os.tmpdir());
const profile = await fs.mkdtemp(path.join(temporary, 'grand-web-auto-chrome-'));
let server;
if (!suppliedUrl) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary' };
  server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const file = path.resolve('dist', url.pathname === '/' ? 'index.html' : '.' + url.pathname);
    if (!file.startsWith(path.resolve('dist') + path.sep)) return res.writeHead(403).end();
    try {
      const contents = await fs.readFile(file);
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' }).end(contents);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
}
const base = suppliedUrl ?? `http://127.0.0.1:${server.address().port}/`;
const chrome = spawn(chromePath, [
  '--headless=new', '--enable-unsafe-swiftshader', '--disable-backgrounding-occluded-windows',
  '--disable-background-timer-throttling', '--no-first-run', '--remote-debugging-port=0',
  `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore', windowsHide: true });
let launchError;
chrome.on('error', (error) => { launchError = error; });

async function until(callback, label, timeout = 20000) {
  const stop = Date.now() + timeout;
  while (Date.now() < stop) {
    const value = await callback();
    if (value) return value;
    await wait(85);
  }
  throw Error(`Timed out waiting for ${label}`);
}

let socket;
let screenshot;
let closeBrowser;
const errors = [];
const logs = [];
try {
  const [port] = (await until(() => {
    if (launchError) throw launchError;
    return fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8').catch(() => null);
  }, 'Chrome')).split('\n');
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(tabs.find((target) => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((done, reject) => {
    socket.addEventListener('open', done, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const pending = new Map();
  let id = 0;
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const detail = msg.params.args.map((arg) => arg.value ?? arg.description).join(' ');
      if (msg.params.type === 'error') errors.push(detail);
      if (['warning', 'error'].includes(msg.params.type)) logs.push(detail);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const request = ++id;
    pending.set(request, { resolve, reject });
    socket.send(JSON.stringify({ id: request, method, params }));
  });
  closeBrowser = () => send('Browser.close');
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  const snap = () => evaluate('window.grandWebAuto?.snapshot()');
  const key = (code, type) => send('Input.dispatchKeyEvent', { code, type, key: code.startsWith('Key') ? code[3].toLowerCase() : code, windowsVirtualKeyCode: code.startsWith('Key') ? code.charCodeAt(3) : undefined });
  const press = async (code) => { await key(code, 'rawKeyDown'); await wait(110); await key(code, 'keyUp'); };
  screenshot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(`.local/${name}.png`, Buffer.from(data, 'base64'));
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  const url = new URL(base);
  url.searchParams.set('debug', '1');
  if (!webgpu) url.searchParams.set('renderer', 'webgl');
  await send('Page.navigate', { url: url.href });
  await until(async () => {
    if (errors.length) throw Error(errors.join('\n'));
    const state = await snap();
    return state && state.frames >= 120 && state.streamed >= 24;
  }, 'live city');
  const start = await snap();
  assert.equal(start.backend, webgpu ? 'WebGPU' : 'WebGL2');
  const gpu = await evaluate(`(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
  })()`);
  assert.equal(start.driving, false);
  assert.equal(start.worker, true);
  assert.equal(start.traffic.length, 18);
  assert.equal(start.wheelLoads.filter((x) => x > 100).length, 4);
  assert.ok(start.vegetation.near > 0 && start.vegetation.far > 0 && start.vegetation.grass > 0);
  assert.equal(start.vehicleVisual.model, 'spectral-near');
  assert.equal(start.vehicleVisual.lampsOn, true);
  assert.equal(start.vehicleVisual.beamsOn, true);
  assert.equal(await evaluate('document.querySelector("#interaction").hidden'), false);
  await screenshot(webgpu ? 'gpu-start' : 'start');
  console.log('Loaded', start.backend, gpu, start.performance, start.player, start.car);

  await key('Space', 'rawKeyDown');
  await until(async () => (await snap()).player.y > start.player.y + 0.4, 'jump');
  await key('Space', 'keyUp');
  await until(async () => (await snap()).grounded, 'landing');
  await key('KeyW', 'rawKeyDown');
  await until(async () => (await snap()).player.z < start.player.z - 0.6, 'walk');
  assert.equal((await snap()).animation, 'walk');
  const step = await until(async () => {
    const state = await snap();
    return state.actor.locked.some(Boolean) && state.actor.feet.every((foot) => foot.length === 3) && state;
  }, 'planted foot');
  assert.ok(step.actor.plantDrift < 0.08);
  await key('KeyW', 'keyUp');
  await screenshot(webgpu ? 'gpu-walk' : 'walk');

  await until(async () => {
    const state = await snap();
    return state.grounded && !(await evaluate('document.querySelector("#interaction").hidden'));
  }, 'driver door prompt');
  await press('KeyE');
  await until(async () => {
    const state = await snap();
    const message = await evaluate('document.querySelector("#mission-detail").textContent');
    if (/blocked|Couldn.t reach/.test(message)) throw Error(`${message} ${JSON.stringify(state.player)}`);
    return state.interaction === 'approach' || state.interaction === 'enter';
  }, 'driver door approach');
  await until(async () => {
    const state = await snap();
    return state.interaction === 'enter' && state.vehicleVisual.doorAngle < -0.9;
  }, 'open driver door on entry');
  await screenshot(webgpu ? 'gpu-enter' : 'enter');
  await until(async () => {
    const state = await snap();
    return state.interaction === 'enter' && state.interactionTime > 1.03;
  }, 'character crosses the open doorway');
  await screenshot(webgpu ? 'gpu-enter-mid' : 'enter-mid');
  await until(async () => (await snap()).driving, 'vehicle entry');
  assert.equal((await snap()).camera, 'Chase');
  const driver = await snap();
  assert.equal(driver.vehicleVisual.doorAngle, 0);
  assert.equal(driver.interaction, 'seated');
  assert.ok(Math.abs(driver.actor.pelvis[0] - driver.car.x) > 0.18);
  assert.ok(Math.abs(driver.actor.pelvis[2] - driver.car.z) < 0.58);
  assert.ok(driver.actor.head[1] - driver.car.y < 0.81, `Driver head above cabin: ${driver.actor.head[1] - driver.car.y}`);
  await screenshot(webgpu ? 'gpu-seated' : 'seated');
  await press('KeyL');
  assert.equal((await snap()).vehicleVisual.lampsOn, false);
  assert.equal((await snap()).vehicleVisual.beamsOn, false);
  await press('KeyL');
  assert.equal((await snap()).vehicleVisual.lampsOn, true);
  await press('KeyC');
  assert.equal((await snap()).camera, 'Wide chase');
  await press('KeyC');
  assert.equal((await snap()).camera, 'Hood');
  await screenshot(webgpu ? 'gpu-hood' : 'hood');
  await press('KeyC');
  await key('KeyW', 'rawKeyDown');
  await until(async () => (await snap()).speed > 11, 'vehicle acceleration', 15000);
  assert.ok((await snap()).vehicleVisual.wheels.every(([, spin]) => Math.abs(spin) > 0.05));
  await screenshot(webgpu ? 'gpu-driving' : 'driving');
  await until(async () => (await snap()).cell[1] <= -2, 'streaming across two blocks', 22000);
  const cruising = await snap();
  await press('KeyE');
  assert.equal((await snap()).interaction, 'seated');
  await key('KeyD', 'rawKeyDown');
  const wheelAngles = await until(async () => {
    const wheels = (await snap()).vehicleVisual.wheels;
    return wheels.slice(0, 2).every(([steer]) => Math.abs(steer) > 1) && wheels;
  }, 'front wheels responding to steering input');
  await until(async () => (await snap()).car.x > cruising.car.x + 0.6, 'right steering');
  assert.ok(wheelAngles.slice(2).every(([steer]) => Math.abs(steer) < 0.01));
  await key('KeyD', 'keyUp');
  await key('KeyW', 'keyUp');
  await key('Space', 'rawKeyDown');
  await until(async () => (await snap()).vehicleVisual.braking, 'brake light');
  await until(async () => (await snap()).speed < 3.3, 'vehicle braking', 12000);
  const stopped = await snap();
  assert.ok(stopped.car.z < start.car.z - 12);
  assert.ok(stopped.traffic.some(([x, z], i) => Math.hypot(x - start.traffic[i][0], z - start.traffic[i][1]) > 3));
  await until(async () => (await snap()).speed < 0.24, 'safe stop');
  await key('Space', 'keyUp');
  await press('KeyR');
  await until(async () => {
    const state = await snap();
    return Math.abs(state.car.z - start.car.z) < 0.5 && state.speed < 0.17;
  }, 'recover to clear driver door');
  await wait(500);
  await press('KeyE');
  await until(async () => (await snap()).interaction === 'exit', 'seat exit');
  await until(async () => (await snap()).vehicleVisual.doorAngle < -0.9, 'open driver door on exit');
  await screenshot(webgpu ? 'gpu-exit' : 'exit');
  await until(async () => !(await snap()).driving, 'vehicle exit');
  const exited = await snap();
  assert.equal(exited.vehicleVisual.doorAngle, 0);
  assert.ok(exited.player.x < exited.car.x - 1.3);
  await key('KeyA', 'rawKeyDown');
  await until(async () => {
    const state = await snap();
    return state.player.x < exited.player.x - 1.04 && state.player.y > exited.player.y + 0.11;
  }, 'turn and step up on curb');
  await key('KeyA', 'keyUp');
  const curb = await snap();
  assert.ok(Math.abs(Math.sin(curb.actor.yaw)) > 0.70);
  await key('ShiftLeft', 'rawKeyDown');
  await key('KeyW', 'rawKeyDown');
  await until(async () => {
    const state = await snap();
    return state.animation === 'run' && Math.hypot(state.player.x - curb.player.x, state.player.z - curb.player.z) > 0.65;
  }, 'running');
  await until(async () => (await snap()).animation === 'sprint', 'sprinting');
  await screenshot(webgpu ? 'gpu-sprint' : 'sprint');
  await key('KeyW', 'keyUp');
  await key('ShiftLeft', 'keyUp');
  await press('KeyR');
  await until(async () => Math.abs((await snap()).car.z - start.car.z) < 0.5, 'vehicle recovery');
  assert.ok((await snap()).vegetation.time > start.vegetation.time + 2);
  await press('Escape');
  assert.equal((await snap()).paused, true);
  assert.equal(await evaluate('document.querySelector("#menu").hidden'), false);
  await screenshot(webgpu ? 'gpu-pause' : 'pause');
  await press('Escape');
  assert.equal((await snap()).paused, false);
  await press('F3');
  assert.equal(await evaluate('document.querySelector("#performance").hidden'), false);
  const beforeLook = (await snap()).viewYaw;
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 830, y: 410, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 945, y: 420, button: 'none', buttons: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 945, y: 420, button: 'left', buttons: 0, clickCount: 1 });
  await until(async () => Math.abs((await snap()).viewYaw - beforeLook) > 0.3, 'drag to look');
  console.log('Controls verified', { start: start.car, stopped: stopped.car, cruise: cruising.performance, end: (await snap()).performance, renderer: start.backend, gpu });
  assert.deepEqual(errors, []);
  console.log('Browser warnings:', logs);
} catch (error) {
  console.error(error, errors, logs);
  await screenshot?.('failure').catch(() => {});
  process.exitCode = 1;
} finally {
  if (closeBrowser) await Promise.race([closeBrowser().catch(() => {}), wait(1200)]);
  socket?.close();
  if (chrome.exitCode === null) chrome.kill();
  server?.close();
  if (path.dirname(profile) === temporary && path.basename(profile).startsWith('grand-web-auto-chrome-')) {
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 160 }).catch(() => {});
  }
}
