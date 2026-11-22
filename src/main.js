import RAPIER from '@dimforge/rapier3d-compat';
import { Quat } from 'playcanvas';
import { START } from './city/layout.js';
import { CityStreamer } from './city/streamer.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { loadModels, makeCar, makeCharacter, staticModels } from './render/assets.js';
import { FollowCamera } from './render/camera.js';
import { createScene } from './render/scene.js';
import { makeFalcon } from './render/vehicle-visual.js';
import { AmbientSim } from './sim/ambient.js';
import { CharacterPhysics, footY } from './sim/character.js';
import { angleDelta, lerp, yawRotation } from './sim/math.js';
import { CarPhysics, STEP } from './sim/vehicle.js';
import { VehicleInteraction } from './sim/vehicle-interaction.js';
import './style.css';

const canvas = document.querySelector('#game');
const params = new URLSearchParams(location.search);
const input = new Input(canvas);
let drive = false;
let paused = false;
let interact = false;
const hud = new Hud({ pause: () => setPaused(!paused), interact: () => { interact = true; } });
let ready = false;

function setPaused(value) {
  if (!ready || paused === value) return;
  paused = value;
  interact = false;
  input.clear();
  hud.pause(value);
}

async function boot() {
  const [scene] = await Promise.all([createScene(canvas, params.get('renderer')), RAPIER.init()]);
  const { app, shapes } = scene;
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP;
  world.maxCcdSubsteps = 2;
  const models = await loadModels(app);
  const city = new CityStreamer(scene, world, staticModels(models), START.player.x, START.player.z);
  const car = new CarPhysics(world, START.car);
  const player = new CharacterPhysics(world, START.player);
  const carVisual = makeFalcon(app.root, models, car, { paint: params.get('paint') })
    || makeCar(app.root, shapes, models, 'sport', car);
  const playerVisual = makeCharacter(app.root, shapes, models.playerMotion ?? models.player, '#d17b52', false, world);
  const vehicleInteraction = new VehicleInteraction(world, player, car);
  const ambient = new AmbientSim(scene, world, models);
  const camera = new FollowCamera(scene, world);
  let previousCar = car.body.translation();
  let previousRotation = car.body.rotation();
  let previousPlayer = player.body.translation();
  let previousPlayerYaw = player.yaw;
  let accumulator = 0;
  let message = '';
  let messageUntil = 0;
  let physicsMs = 0;
  const initialInput = { forward: false, back: false, steer: 0, run: false, jump: false };
  let lastCommand = initialInput;
  const rotation = new Quat();
  const oldQ = new Quat();
  const newQ = new Quat();
  const playerRotation = new Quat();
  const localRotation = new Quat();
  const focus = {};
  const carPoint = {};
  const personPoint = {};
  const parkedRange = 58;
  const tell = (text, now) => {
    message = text;
    messageUntil = now + 2300;
  };
  const blendPosition = (out, from, to, alpha) => {
    out.x = lerp(from.x, to.x, alpha);
    out.y = lerp(from.y, to.y, alpha);
    out.z = lerp(from.z, to.z, alpha);
  };

  for (let i = 0; i < 30; i++) {
    player.step(initialInput, camera.yaw);
    car.step({ parked: true });
    world.step();
  }
  previousCar = car.body.translation();
  previousRotation = car.body.rotation();
  previousPlayer = player.body.translation();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setPaused(true);
  });

  function update(dt) {
    const now = performance.now();
    if (input.action('Escape')) setPaused(!paused);
    if (input.action('F3')) hud.toggleMetrics();
    if (paused) {
      accumulator = 0;
      return;
    }
    camera.look(input.look(), drive);
    if (input.action('KeyR') && !vehicleInteraction.active) {
      if (drive) city.update(START.car.x, START.car.z);
      car.reset();
      previousCar = car.body.translation();
      previousRotation = car.body.rotation();
      if (drive) camera.followVehicle(car.yaw);
      tell('Falcon XR recovered to the starting curb.', now);
    }
    if (input.action('KeyE') || interact) {
      const response = carVisual.hasDoor ? vehicleInteraction.request() : '';
      if (response) tell(response, now);
      interact = false;
    }
    if (input.action('KeyC') && vehicleInteraction.seated) camera.cycle();
    if (input.action('KeyL') && vehicleInteraction.seated) carVisual.toggleLamps?.();
    const wanted = drive ? car.body.translation() : player.body.translation();
    city.update(wanted.x, wanted.z);
    const parked = car.body.translation();
    const simulateCar = drive || Math.hypot(parked.x - wanted.x, parked.z - wanted.z) <= parkedRange;
    if (car.body.isEnabled() !== simulateCar) car.body.setEnabled(simulateCar);

    accumulator = Math.min(accumulator + dt, STEP * 4);
    while (accumulator >= STEP) {
      const tickStart = performance.now();
      const command = input.read();
      lastCommand = command;
      previousCar = car.body.translation();
      previousRotation = car.body.rotation();
      previousPlayer = player.body.translation();
      previousPlayerYaw = player.yaw;
      if (vehicleInteraction.active) {
        const response = vehicleInteraction.step();
        if (response) tell(response, now);
        const driving = vehicleInteraction.seated || vehicleInteraction.mode === 'exit';
        if (drive !== driving) {
          drive = driving;
          if (drive) camera.followVehicle(car.yaw);
          else {
            previousPlayer = player.body.translation();
            previousPlayerYaw = player.yaw;
          }
        }
      } else if (!drive) player.step(command, camera.yaw);
      if (simulateCar) car.step(vehicleInteraction.seated && !vehicleInteraction.active ? { ...command, steer: -command.steer } : { parked: true });
      ambient.step(STEP, wanted, drive ? [{ ...previousCar, width: 2.0 }] : [
        { ...previousCar, width: 2 }, { ...previousPlayer, width: 1.3 },
      ]);
      world.step();
      physicsMs = lerp(physicsMs, performance.now() - tickStart, 0.06);
      accumulator -= STEP;
    }

    const alpha = accumulator / STEP;
    const p = player.body.translation();
    const c = car.body.translation();
    const q = car.body.rotation();
    blendPosition(carPoint, previousCar, c, alpha);
    blendPosition(personPoint, previousPlayer, p, alpha);
    personPoint.y = footY(personPoint);
    oldQ.set(previousRotation.x, previousRotation.y, previousRotation.z, previousRotation.w);
    newQ.set(q.x, q.y, q.z, q.w);
    rotation.slerp(oldQ, newQ, alpha);
    const entryFrame = vehicleInteraction.frame(carPoint, rotation);
    if (entryFrame) {
      const poseYaw = yawRotation(entryFrame.yaw);
      localRotation.set(poseYaw.x, poseYaw.y, poseYaw.z, poseYaw.w);
      playerRotation.mul2(rotation, localRotation);
      playerVisual.root.setPosition(entryFrame.position.x, entryFrame.position.y, entryFrame.position.z);
      playerVisual.root.setRotation(playerRotation);
      playerVisual.controller?.vehicle(entryFrame, dt);
    } else {
      playerVisual.root.setPosition(personPoint.x, personPoint.y, personPoint.z);
      const yaw = previousPlayerYaw + angleDelta(previousPlayerYaw, player.yaw) * alpha;
      playerVisual.root.setEulerAngles(0, yaw * 180 / Math.PI, 0);
      if (playerVisual.controller) playerVisual.controller.locomotion(player, dt);
      else playerVisual.animate(player.motion, dt);
    }
    const drivingView = drive && !vehicleInteraction.active;
    Object.assign(focus, drivingView ? carPoint : entryFrame?.position ?? personPoint);
    ambient.render(focus, dt, STEP * (1 - alpha));
    camera.update(dt, focus, drivingView ? car : null);
    const view = scene.camera.getPosition();
    city.renderVegetation(dt, view.x, view.z);
    const carVelocity = car.body.linvel();
    const directionalSpeed = carVelocity.x * Math.sin(car.yaw) + carVelocity.z * Math.cos(car.yaw);
    const driveDirection = Number(lastCommand.forward) - Number(lastCommand.back);
    const braking = Boolean(drive && (lastCommand.handbrake || driveDirection * directionalSpeed < -0.65));
    carVisual.setDoor?.(vehicleInteraction.angle);
    carVisual.update(carPoint, rotation, view, braking);
    const gear = directionalSpeed < -0.55 ? 'R' : car.speed < 0.4 ? 'N' : String(Math.min(5, 1 + Math.floor(car.speed / 8)));
    hud.update(now, {
      car: carPoint, focus, yaw: camera.yaw, facing: drive ? car.yaw : player.yaw,
      speed: drive ? car.speed : 0, driving: drive,
      canEnter: Boolean(carVisual.hasDoor && !vehicleInteraction.active && vehicleInteraction.nearby() && vehicleInteraction.stopped()), gear,
      camera: camera.name, traffic: ambient.positions, message: now < messageUntil ? message : '',
    });
    hud.record(now, scene.backend, app.stats, {
      physicsMs, chunks: city.chunks.size, resolution: `${canvas.width}×${canvas.height}`,
    });
  }

  if (params.has('debug')) {
    window.grandWebAuto = {
      snapshot: () => ({
        player: player.body.translation(), animation: player.motion, grounded: player.grounded,
        car: car.body.translation(), speed: car.speed, wheelLoads: car.wheels.map((wheel) => wheel.load),
        camera: drive ? camera.name : 'Third person', viewYaw: camera.yaw, driving: drive, paused,
        backend: scene.backend, frames: hud.frames, performance: { ...hud.samples },
        streamed: city.chunks.size, cell: [city.centerX, city.centerZ], worker: Boolean(city.worker),
        vehicleVisual: carVisual.state,
        interaction: vehicleInteraction.mode,
        interactionTime: vehicleInteraction.elapsed,
        actor: { ...playerVisual.controller?.state, speed: player.speed, yaw: player.yaw,
          position: playerVisual.root.getPosition().toArray() },
        vegetation: {
          time: city.vegetation.time,
          near: [...city.chunks.values()].filter((chunk) => chunk.root.enabled && chunk.plants.near.enabled).length,
          far: [...city.chunks.values()].filter((chunk) => chunk.root.enabled && chunk.plants.far.enabled).length,
          grass: [...city.chunks.values()].filter((chunk) => chunk.root.enabled && chunk.plants.grass.enabled).length,
        },
        traffic: [...ambient.positions.ids].map((id) => [ambient.positions.x[id], ambient.positions.z[id]]),
      }),
    };
  }
  ready = true;
  hud.ready();
  update(STEP);
  app.on('update', update);
  app.start();
}

boot().catch((error) => {
  console.error('Grand Web Auto failed to start.', error);
  hud.failed();
});
