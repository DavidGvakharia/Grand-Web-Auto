import { readFile, writeFile } from 'node:fs/promises';

const [source, target] = process.argv.slice(2);
const model = await readFile(source);
const jsonBytes = model.readUInt32LE(12);
const gltf = JSON.parse(model.toString('utf8', 20, 20 + jsonBytes));
const binary = model.subarray(28 + jsonBytes);
const names = new Set([
  'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land',
  'Sitting_Enter', 'Sitting_Exit', 'Driving_Loop', 'Interact',
]);
gltf.animations = gltf.animations.filter(({ name }) => names.has(name));

const accessors = new Set();
for (const { primitives } of gltf.meshes) {
  for (const primitive of primitives) {
    Object.values(primitive.attributes).forEach((id) => accessors.add(id));
    accessors.add(primitive.indices);
  }
}
for (const skin of gltf.skins) accessors.add(skin.inverseBindMatrices);
for (const { samplers } of gltf.animations) {
  for (const sampler of samplers) accessors.add(sampler.input).add(sampler.output);
}
const remap = new Map([...accessors].sort((a, b) => a - b).map((id, index) => [id, index]));
gltf.accessors = gltf.accessors.filter((_, index) => remap.has(index));
for (const { primitives } of gltf.meshes) {
  for (const primitive of primitives) {
    primitive.indices = remap.get(primitive.indices);
    for (const key of Object.keys(primitive.attributes)) primitive.attributes[key] = remap.get(primitive.attributes[key]);
  }
}
for (const skin of gltf.skins) skin.inverseBindMatrices = remap.get(skin.inverseBindMatrices);
for (const { samplers } of gltf.animations) {
  for (const sampler of samplers) {
    sampler.input = remap.get(sampler.input);
    sampler.output = remap.get(sampler.output);
  }
}
const views = new Set([...gltf.accessors, ...(gltf.images ?? [])].map(({ bufferView }) => bufferView));
const viewMap = new Map();
const packed = [];
let offset = 0;
const pad = (length, byte = 0) => Buffer.alloc((4 - length % 4) % 4, byte);
gltf.bufferViews = gltf.bufferViews.filter((view, index) => {
  if (!views.has(index)) return false;
  viewMap.set(index, viewMap.size);
  const start = view.byteOffset ?? 0;
  const data = binary.subarray(start, start + view.byteLength);
  const aligned = pad(data.length);
  packed.push(data, aligned);
  view.byteOffset = offset;
  offset += data.length + aligned.length;
  return true;
});
for (const object of [...gltf.accessors, ...(gltf.images ?? [])]) object.bufferView = viewMap.get(object.bufferView);
gltf.buffers[0].byteLength = offset;
const raw = Buffer.from(JSON.stringify(gltf));
const json = Buffer.concat([raw, pad(raw.length, 32)]);
const header = Buffer.alloc(20);
header.write('glTF');
header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + json.length + offset, 8);
header.writeUInt32LE(json.length, 12);
header.write('JSON', 16);
const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(offset);
binHeader.write('BIN\0', 4);
await writeFile(target, Buffer.concat([header, json, binHeader, ...packed]));
