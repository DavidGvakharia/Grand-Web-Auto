import {
  AppBase, AppOptions, AnimComponentSystem, BoundingBox, BoxGeometry, CameraComponentSystem,
  Color, ContainerHandler, createGraphicsDevice, DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU,
  Entity, FILLMODE_FILL_WINDOW, FOG_LINEAR, LightComponentSystem, MaterialHandler, Mat4,
  Mesh, MeshInstance, Quat, RenderComponentSystem, RESOLUTION_AUTO, SphereGeometry,
  StandardMaterial, TextureHandler, Vec3, VertexBuffer, VertexFormat,
} from 'playcanvas';

const PALETTE = {
  road: '#484a54', sidewalk: '#aba1a1', paving: '#b9a9a5', paint: '#d9d4c8', gold: '#e6ad64',
  grass: '#6d8674', asphalt: '#525361', dirt: '#9a8f89', water: '#638b9c', seawall: '#aba2a0',
  bark: '#806450', steel: '#4f515e', black: '#303640',
  glass: '#596b84', glassWarm: '#8a7b83', roof: '#93878c', trim: '#c3b2a5',
  stone0: '#bfa89d', stone1: '#8d94a5', stone2: '#c4b4a7', stone3: '#a47873', stone4: '#99a0a2',
  light: '#ffe4ba', red: '#ff726a', car: '#bf5243', rubber: '#292e39', rim: '#a6adb7',
};

export async function createScene(canvas, renderer) {
  const device = await createGraphicsDevice(canvas, {
    deviceTypes: renderer === 'webgl' ? [DEVICETYPE_WEBGL2] : [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2],
    alpha: false,
    antialias: true,
    powerPreference: 'high-performance',
  });
  const app = new AppBase(canvas);
  const options = new AppOptions();
  options.graphicsDevice = device;
  options.componentSystems = [RenderComponentSystem, CameraComponentSystem, LightComponentSystem, AnimComponentSystem];
  options.resourceHandlers = [TextureHandler, ContainerHandler, MaterialHandler];
  app.init(options);
  device.maxPixelRatio = Math.min(device.maxPixelRatio, 1.35);
  app.setCanvasResolution(RESOLUTION_AUTO);
  app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
  window.addEventListener('resize', () => app.resizeCanvas());

  const horizon = new Color().fromString('#dfb4a2');
  app.scene.ambientLight = new Color(0.70, 0.69, 0.77);
  app.scene.fog.type = FOG_LINEAR;
  app.scene.fog.color = horizon;
  app.scene.fog.start = 54;
  app.scene.fog.end = 215;
  const sky = new Entity('Evening sky');
  const skyGeometry = new SphereGeometry({ radius: 270, latitudeBands: 28, longitudeBands: 32 });
  const skyColors = [];
  const top = new Color().fromString('#617aaf');
  const mix = new Color();
  for (let i = 1; i < skyGeometry.positions.length; i += 3) {
    const altitude = Math.max(0, Math.min(1, skyGeometry.positions[i] / 120));
    mix.lerp(horizon, top, altitude ** 0.78);
    skyColors.push(Math.round(mix.r * 255), Math.round(mix.g * 255), Math.round(mix.b * 255), 255);
  }
  skyGeometry.colors = skyColors;
  const skyMesh = Mesh.fromGeometry(device, skyGeometry);
  const skyMaterial = new StandardMaterial();
  skyMaterial.useFog = false;
  skyMaterial.useLighting = false;
  skyMaterial.emissive.set(1, 1, 1);
  skyMaterial.emissiveMapVertexColor = true;
  skyMaterial.cull = 0;
  skyMaterial.depthWrite = false;
  skyMaterial.update();
  sky.addComponent('render', { meshInstances: [new MeshInstance(skyMesh, skyMaterial)], castShadows: false, receiveShadows: false });
  sky.render.meshInstances[0].drawOrder = -100;
  app.root.addChild(sky);

  const camera = new Entity('Follow camera');
  camera.addComponent('camera', { clearColor: horizon, fov: 62, nearClip: 0.055, farClip: 315 });
  app.root.addChild(camera);
  const sun = new Entity('Sunlight');
  sun.addComponent('light', {
    type: 'directional', color: new Color(1, 0.79, 0.63), intensity: 1.8,
    castShadows: renderer !== 'low', shadowDistance: 42, shadowResolution: 1024,
    shadowBias: 0.23, normalOffsetBias: 0.16,
  });
  sun.setEulerAngles(43, -39, 16);
  app.root.addChild(sun);

  const shapes = new ShapeLibrary(app);
  return { app, camera, sky, sun, shapes, backend: device.isWebGPU ? 'WebGPU' : 'WebGL2' };
}

export class ShapeLibrary {
  constructor(app) {
    this.app = app;
    this.device = app.graphicsDevice;
    this.box = Mesh.fromGeometry(this.device, new BoxGeometry());
    this.box.incRefCount();
    this.format = VertexFormat.getDefaultInstancingFormat(this.device);
    this.materials = new Map();
    this.position = new Vec3();
    this.rotation = new Quat();
    this.scale = new Vec3();
    this.matrix = new Mat4();
  }

  material(name) {
    if (!this.materials.has(name)) {
      const material = new StandardMaterial();
      material.diffuse.fromString(PALETTE[name] ?? name);
      material.gloss = name === 'glass' ? 0.58 : 0.24;
      if (name === 'light' || name === 'red') {
        material.emissive.copy(material.diffuse);
        material.emissiveIntensity = 0.55;
      }
      material.update();
      this.materials.set(name, material);
    }
    return this.materials.get(name);
  }

  shape(parent, name, type, x, y, z, sx, sy, sz, material, shadow = true) {
    const entity = new Entity(name);
    entity.addComponent('render', { type, material: this.material(material), castShadows: shadow });
    parent.addChild(entity);
    entity.setLocalPosition(x, y, z);
    entity.setLocalScale(sx, sy, sz);
    return entity;
  }

  batch(parent, name, bounds, geometry, material, values, castShadows = false, stride = 6) {
    if (!values.length) return null;
    const count = values.length / stride;
    const data = new Float32Array(count * 16);
    for (let i = 0, n = 0; i < count; i++, n += stride) {
      this.position.set(values[n], values[n + 1], values[n + 2]);
      this.scale.set(values[n + 3], values[n + 4], values[n + 5]);
      this.rotation.setFromEulerAngles(stride === 9 ? values[n + 6] : 0,
        stride === 9 ? values[n + 7] : 0, stride === 9 ? values[n + 8] : 0);
      this.matrix.setTRS(this.position, this.rotation, this.scale);
      data.set(this.matrix.data, i * 16);
    }
    const instance = new MeshInstance(geometry, material);
    const buffer = new VertexBuffer(this.device, this.format, count, { data });
    instance.setInstancing(buffer, true);
    const entity = new Entity(name);
    entity.addComponent('render', { meshInstances: [instance], castShadows, receiveShadows: true });
    entity.render.customAabb = new BoundingBox(
      new Vec3(bounds.x + 28, 28, bounds.z + 28), new Vec3(47, 31, 47));
    parent.addChild(entity);
    return buffer;
  }
}
