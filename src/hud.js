import { CHUNK_SIZE, CURB, districtAt, ROAD_WIDTH, WORLD_EDGE } from './city/layout.js';
import { clamp } from './sim/math.js';

const element = (id) => document.getElementById(id);
const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export class Hud {
  constructor(actions) {
    this.nodes = Object.fromEntries([
      'hud', 'loading', 'loading-message', 'menu', 'resume', 'map', 'heading', 'district',
      'mission-title', 'mission-detail', 'interaction', 'vehicle-label', 'speed', 'gear', 'camera-name',
      'speed-fill', 'fps', 'performance', 'performance-button', 'metrics', 'touch-run', 'touch-jump', 'touch-camera',
    ].map((name) => [name, element(name)]));
    this.ctx = this.nodes.map.getContext('2d', { alpha: false });
    this.values = new Map();
    this.frameTimes = new Float32Array(360);
    this.frames = 0;
    this.lastFrame = 0;
    this.sampleAfter = 0;
    this.nextFps = 0;
    this.nextMap = 0;
    this.samples = { fps: 0, p95Ms: 0 };
    element('pause-button').addEventListener('click', actions.pause);
    element('controls-button').addEventListener('click', actions.pause);
    this.nodes.resume.addEventListener('click', actions.pause);
    this.nodes.interaction.addEventListener('click', (event) => {
      actions.interact();
      event.currentTarget.blur();
    });
    this.nodes['performance-button'].addEventListener('click', this.toggleMetrics);
    this.nodes.menu.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') {
        event.preventDefault();
        this.nodes.resume.focus();
      }
    });
  }

  toggleMetrics = () => {
    this.nodes.performance.hidden = !this.nodes.performance.hidden;
    this.nodes['performance-button'].setAttribute('aria-pressed', String(!this.nodes.performance.hidden));
    this.nodes['performance-button'].blur();
  };

  ready() {
    this.nodes.loading.hidden = true;
    this.nodes.hud.hidden = false;
    this.sampleAfter = performance.now() + 2100;
  }

  failed() {
    this.nodes.loading.classList.add('failed');
    this.nodes['loading-message'].textContent = 'The game could not start. Enable hardware acceleration in a WebGL2-capable browser, then reload.';
  }

  pause(paused) {
    this.nodes.menu.hidden = !paused;
    this.nodes.hud.inert = paused;
    if (paused) this.nodes.resume.focus();
    else this.nodes.resume.blur();
    this.lastFrame = 0;
  }

  text(key, value) {
    if (this.values.get(key) === value) return;
    this.values.set(key, value);
    this.nodes[key].textContent = value;
  }

  update(now, state) {
    const { car, focus, yaw, facing, speed, driving, canEnter, camera, gear, traffic, message } = state;
    const { interaction, 'touch-run': touchRun, 'touch-camera': touchCamera, 'touch-jump': touchJump } = this.nodes;
    const kmh = Math.round(speed * 3.6);
    this.text('heading', compass[(Math.round((Math.PI - yaw) * 4 / Math.PI) % 8 + 8) % 8]);
    this.text('district', districtAt(focus.x, focus.z));
    this.text('speed', String(kmh).padStart(3, '0'));
    this.text('gear', driving ? gear : '—');
    this.text('camera-name', driving ? camera : 'Third person');
    this.text('vehicle-label', driving ? 'Falcon XR' : 'On foot');
    this.text('mission-title', driving ? 'Explore the district' : 'Find your ride');
    this.text('mission-detail', message || (driving ? 'Take the Falcon XR for a drive.' : 'The Falcon XR is marked on your map.'));
    this.nodes['speed-fill'].style.width = `${clamp(kmh / 180, 0, 1) * 100}%`;
    touchRun.hidden = driving;
    touchCamera.hidden = !driving;
    touchJump.textContent = driving ? 'Brake' : 'Jump';
    const prompt = driving ? (speed < 4 ? 'Exit vehicle' : '') : canEnter ? 'Enter Falcon XR' : '';
    interaction.hidden = !prompt;
    interaction.lastElementChild.textContent = prompt;
    if (now >= this.nextMap) {
      this.drawMap(focus, facing, driving ? null : car, traffic);
      this.nextMap = now + 85;
    }
  }

  record(now, backend, stats, details) {
    if (now < this.sampleAfter) return;
    if (this.lastFrame) this.frameTimes[this.frames++ % this.frameTimes.length] = now - this.lastFrame;
    this.lastFrame = now;
    if (now < this.nextFps || this.frames < 2) return;
    this.nextFps = now + 600;
    const times = this.frameTimes.slice(0, Math.min(this.frameTimes.length, this.frames)).sort();
    const mean = times.reduce((total, time) => total + time, 0) / times.length;
    const fps = Math.round(1000 / mean);
    const p95Ms = times[Math.ceil(times.length * 0.95) - 1];
    this.samples = { fps, p95Ms, drawCalls: stats.drawCalls.total, ...details };
    this.text('fps', String(fps));
    this.text('metrics', `${backend} · ${details.resolution}\n${mean.toFixed(1)} ms avg / ${p95Ms.toFixed(1)} p95\n${details.physicsMs.toFixed(2)} ms physics / tick\n${stats.drawCalls.total} draw calls\n${details.chunks} chunks resident\n60 Hz physics / 15 Hz traffic AI`);
  }

  drawMap(position, heading, car, traffic) {
    const { ctx } = this;
    const { width, height } = this.nodes.map;
    const scale = 2.25;
    const x0 = width / 2 - position.x * scale;
    const y0 = height / 2 - position.z * scale;
    ctx.fillStyle = '#586d78';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#737078';
    ctx.fillRect(x0 - WORLD_EDGE * scale, y0 - WORLD_EDGE * scale, WORLD_EDGE * 2 * scale, WORLD_EDGE * 2 * scale);
    const index = (coordinate) => Math.floor(coordinate / CHUNK_SIZE);
    const xi = index(position.x - width / (2 * scale) - ROAD_WIDTH);
    const zi = index(position.z - height / (2 * scale) - ROAD_WIDTH);
    const edge = WORLD_EDGE * scale;
    const road = ROAD_WIDTH * scale;
    ctx.fillStyle = '#414650';
    for (let x = xi; x <= xi + 4; x++) {
      if (Math.abs(x * CHUNK_SIZE) < WORLD_EDGE) ctx.fillRect(x0 + x * CHUNK_SIZE * scale - road / 2, y0 - edge, road, edge * 2);
    }
    for (let z = zi; z <= zi + 4; z++) {
      if (Math.abs(z * CHUNK_SIZE) < WORLD_EDGE) ctx.fillRect(x0 - edge, y0 + z * CHUNK_SIZE * scale - road / 2, edge * 2, road);
    }
    ctx.fillStyle = '#889389';
    for (const [x, z] of [[-1, -1], [1, 0], [-3, 1]]) {
      const inset = ROAD_WIDTH / 2 + CURB + 3;
      const size = (CHUNK_SIZE - inset * 2) * scale;
      ctx.fillRect(x0 + (x * CHUNK_SIZE + inset) * scale, y0 + (z * CHUNK_SIZE + inset) * scale, size, size);
    }
    ctx.fillStyle = '#b6b5bd';
    for (const id of traffic.ids) ctx.fillRect(x0 + traffic.x[id] * scale - 2, y0 + traffic.z[id] * scale - 2, 4, 4);
    if (car) {
      ctx.save();
      ctx.translate(clamp(x0 + car.x * scale, 12, width - 12), clamp(y0 + car.z * scale, 12, height - 12));
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffab80';
      ctx.fillRect(-5, -5, 10, 10);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate(Math.PI - heading);
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(8, 9);
    ctx.lineTo(0, 5);
    ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#242832';
    ctx.stroke();
    ctx.fillStyle = '#fff1e3';
    ctx.fill();
    ctx.restore();
  }
}
