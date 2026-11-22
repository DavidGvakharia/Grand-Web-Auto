import RAPIER from '@dimforge/rapier3d-compat';
import { AnimClip, AnimEvaluator, DefaultAnimBinder, Quat, Vec3 } from 'playcanvas';
import { clamp, lerp } from '../sim/math.js';
import { GAIT } from '../sim/character.js';
import { limb, solveLimb } from './limb-ik.js';

const TRACKS = {
  idle: 'Idle_Loop', walk: 'Walk_Loop', run: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop',
  jumpStart: 'Jump_Start', jump: 'Jump_Loop', land: 'Jump_Land',
  reach: 'Interact', sit: 'Sitting_Enter', rise: 'Sitting_Exit', seated: 'Driving_Loop',
};
const cycle = ['idle', 'walk', 'run', 'sprint'];
const speeds = [0, GAIT.walk, GAIT.run, GAIT.sprint];
const strides = [1.19, 1.19, 3.35, 4.24];
const fract = (time) => time - Math.floor(time);
const approach = (current, target, dt, rate) => lerp(current, target, 1 - Math.exp(-dt * rate));
const ANKLE = 0.104;

function gaitAt(speed) {
  const index = clamp(speeds.findLastIndex((value) => value <= speed), 0, 2);
  return [index, clamp((speed - speeds[index]) / (speeds[index + 1] - speeds[index]), 0, 1)];
}

export class PlayerAnimation {
  constructor(actor, model, world) {
    this.actor = actor;
    this.world = world;
    this.evaluator = new AnimEvaluator(new DefaultAnimBinder(actor));
    const resources = new Map(model.animations.map(({ resource }) => [resource.name, resource]));
    this.clips = new Map();
    for (const [name, asset] of Object.entries(TRACKS)) {
      const track = resources.get(asset);
      if (!track) continue;
      const clip = new AnimClip(track, 0, 0, false, false);
      clip.blendWeight = 0;
      this.clips.set(name, clip);
      this.evaluator.addClip(clip);
    }
    this.legs = ['l', 'r'].map((side) => ({
      chain: limb(actor, [`thigh_${side}`, `calf_${side}`, `foot_${side}`]),
      lock: new Vec3(), normal: new Vec3(0, 1, 0), rotation: new Quat(), planted: false, weight: 0, release: false,
      original: new Vec3(), ground: new Vec3(), target: new Vec3(), slope: new Quat(), applied: new Quat(),
    }));
    this.arms = ['l', 'r'].map((side) => limb(actor, [`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`]));
    this.spine = actor.findByName('spine_02');
    this.neck = actor.findByName('neck_01');
    this.head = actor.findByName('Head');
    this.pelvis = actor.findByName('pelvis');
    this.phase = 0;
    this.elapsed = 0;
    this.speed = this.modeTime = this.lean = this.roll = 0;
    this.weights = new Map();
    this.airSamples = new Map(['jumpStart', 'jump', 'land'].map((name) => [name, [0, 0]]));
    this.ray = new RAPIER.Ray(new Vec3(), new Vec3(0, -1, 0));
    this.pose = 'idle';
    this.plantDrift = 0;
  }

  sample(weights) {
    let accumulated = 0;
    for (const [name, clip] of this.clips) {
      const state = weights.get(name);
      const amount = state?.[0] ?? 0;
      accumulated += amount;
      clip.blendWeight = amount > 0 ? amount / accumulated : 0;
      if (state) clip.time = clamp(state[1], 0, 1) * clip.track.duration;
    }
    this.evaluator.update(0);
  }

  groundAt(point, output) {
    this.ray.origin = { x: point.x, y: point.y + 0.42, z: point.z };
    const hit = this.world.castRayAndGetNormal(this.ray, 0.91, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
    if (!hit || hit.normal.y < 0.65) return null;
    output.set(point.x, this.ray.origin.y - hit.timeOfImpact + ANKLE, point.z);
    return hit.normal;
  }

  poseFeet(dt, leftContact, rightContact, plant) {
    const contacts = [leftContact, rightContact];
    let pelvisDrop = 0;
    for (const [i, foot] of this.legs.entries()) {
      const { chain } = foot;
      if (!chain) continue;
      foot.original.copy(chain.end.getPosition());
      const normal = this.groundAt(foot.original, foot.ground);
      if (foot.planted && foot.lock.distance(foot.original) > 0.46) foot.release = true;
      if (foot.release && foot.weight < 0.20) foot.release = false;
      const canPlant = plant && contacts[i] && normal && !foot.release;
      if (canPlant && !foot.planted) {
        foot.lock.copy(foot.ground);
        foot.normal.copy(normal);
        foot.slope.setFromDirections(Vec3.UP, foot.normal);
        foot.rotation.mul2(foot.slope, chain.end.getRotation());
      }
      foot.planted = Boolean(canPlant);
      foot.weight = approach(foot.weight, Number(foot.planted), dt, foot.planted ? 29 : 20);
      if (foot.planted) {
        const reach = chain.upper.getPosition().distance(foot.lock) - chain.a - chain.b + 0.028;
        pelvisDrop = Math.max(pelvisDrop, reach * foot.weight);
      }
    }
    if (this.pelvis && pelvisDrop > 0) {
      const p = this.pelvis.getPosition();
      this.pelvis.setPosition(p.x, p.y - Math.min(0.135, pelvisDrop), p.z);
    }
    let drift = 0;
    for (const foot of this.legs) {
      if (!foot.chain) continue;
      if (foot.weight > 0.015 && plant) {
        foot.target.lerp(foot.original, foot.lock, foot.weight);
        solveLimb(foot.chain, foot.target);
        foot.applied.slerp(foot.chain.end.getRotation(), foot.rotation, foot.weight);
        foot.chain.end.setRotation(foot.applied);
        if (foot.weight > 0.94 && foot.planted) drift = Math.max(drift, foot.lock.distance(foot.chain.end.getPosition()));
      } else if (plant && this.groundAt(foot.original, foot.ground) && foot.original.y < foot.ground.y - 0.014) {
        solveLimb(foot.chain, foot.ground);
      }
    }
    this.plantDrift = drift;
  }

  locomotion(player, dt) {
    this.elapsed += dt;
    this.speed = approach(this.speed, player.speed, dt, 13);
    const [index, ratio] = gaitAt(this.speed);
    if (player.motion !== this.pose) this.modeTime = 0;
    this.pose = player.motion;
    this.modeTime += dt;
    this.phase = fract(this.phase + player.speed * dt / lerp(strides[index], strides[index + 1], ratio));
    const airborne = this.airSamples.has(this.pose);
    let airWeight = 0;
    for (const [name, state] of this.airSamples) {
      const active = name === this.pose;
      state[0] = approach(state[0], Number(active), dt, 19);
      if (active) state[1] = name === 'land'
        ? clamp(0.12 + this.modeTime * 2.55, 0.12, 0.63) : clamp(this.modeTime * 1.55, 0, 0.82);
      airWeight += state[0];
    }
    const weights = this.weights;
    weights.clear();
    weights.set(cycle[index], [(1 - ratio) * (1 - airWeight), this.phase]);
    weights.set(cycle[index + 1], [ratio * (1 - airWeight), this.phase]);
    if (weights.has('idle')) weights.get('idle')[1] = fract(this.elapsed / 2.5);
    if (weights.has('sprint')) {
      weights.get('sprint')[1] = this.phase < 0.5 ? this.phase * 0.9 : 0.45 + (this.phase - 0.5) * 1.10;
    }
    for (const [name, state] of this.airSamples) if (state[0] > 0.001) weights.set(name, state);
    this.sample(weights);
    this.lean = approach(this.lean, clamp(player.acceleration * 0.45 + this.speed * 0.9, -4, 8), dt, 11);
    this.roll = approach(this.roll, clamp(-player.turnRate * this.speed * 0.50, -9, 9), dt, 10);
    this.spine?.rotateLocal(this.lean, 0, this.roll);
    this.neck?.rotateLocal(-this.lean * 0.30, 0, -this.roll * 0.35);
    const stance = index === 0 ? 0.54 : index === 1 ? lerp(0.52, 0.20, ratio) : lerp(0.20, 0.23, ratio);
    const idle = player.speed < 0.16;
    this.poseFeet(dt, idle || this.phase < stance, idle || fract(this.phase + 0.5) < stance,
      player.grounded && (!airborne || this.pose === 'land'));
  }

  vehicle(frame, dt) {
    this.elapsed += dt;
    for (const state of this.airSamples.values()) state[0] = 0;
    this.weights.clear();
    let weight = 0;
    for (const [clip, amount, time] of frame.clips) {
      if (!this.clips.has(clip) || amount <= 0) continue;
      this.weights.set(clip, [amount, time]);
      weight += amount;
    }
    this.weights.set('idle', [Math.max(0, 1 - weight), fract(this.elapsed / 2.5)]);
    this.sample(this.weights);
    this.spine?.rotateLocal(frame.lean ?? 0, 0, frame.sideLean ?? 0);
    this.neck?.rotateLocal(frame.duck ?? 0, 0, 0);
    for (const [i, foot] of this.legs.entries()) {
      foot.planted = false;
      foot.weight = 0;
      foot.release = false;
      if (foot.chain && frame.feet?.[i]) solveLimb(foot.chain, frame.feet[i]);
    }
    for (const [i, arm] of this.arms.entries()) {
      const hand = frame.hands[i];
      if (!arm || hand.influence <= 0.001) continue;
      const target = arm.end.getPosition().clone().lerp(arm.end.getPosition(), hand.point, hand.influence);
      solveLimb(arm, target);
    }
  }

  get state() {
    return {
      phase: this.phase, plantDrift: this.plantDrift,
      planted: this.legs.map((foot) => foot.planted),
      locked: this.legs.map((foot) => foot.planted && foot.weight > 0.94),
      feet: this.legs.map(({ chain }) => chain ? chain.end.getPosition().toArray() : []),
      pelvis: this.pelvis?.getPosition().toArray(),
      head: this.head?.getPosition().toArray(),
    };
  }
}
