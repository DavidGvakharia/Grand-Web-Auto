export function plantVegetation(existingTrees, x, z, park, random, curb) {
  const trees = existingTrees.map(([px, pz, scale], index) => ({
    x: px,
    y: curb + (park && index < 4 ? 0.07 : 0),
    z: pz,
    species: scale < 0 ? 'palm' : (index % 3 === 1 ? 'cypress' : 'elm'),
    size: scale < 0 ? 0.84 + random() * 0.28 : scale,
    yaw: random() * 360,
  }));
  const grass = [];
  if (park) {
    for (let i = 0; i < 380; i++) {
      let dx = 11.7 + random() * 40.6;
      let dz = 11.7 + random() * 40.6;
      if (i < 160) {
        const rim = 12 + random() * 4.5;
        if (i % 2) dx = i % 4 === 1 ? rim : 64 - rim;
        else dz = i % 4 === 0 ? rim : 64 - rim;
      }
      if (Math.abs(dx - 32) < 2.05 || Math.abs(dz - 32) < 2.05) continue;
      const edge = Math.min(dx - 11.7, 52.3 - dx, dz - 11.7, 52.3 - dz);
      grass.push({
        x: x + dx, y: curb + 0.071, z: z + dz, yaw: random() * 360,
        size: (edge < 4 ? 1.23 : 0.78) * (0.66 + random() * 0.75),
      });
    }
  } else {
    for (const tree of trees) {
      for (let i = 0; i < 5; i++) {
        const angle = random() * Math.PI * 2;
        const radius = 0.31 + random() * 0.38;
        grass.push({
          x: tree.x + Math.cos(angle) * radius, y: curb + 0.028,
          z: tree.z + Math.sin(angle) * radius, size: 0.25 + random() * 0.48, yaw: random() * 360,
        });
      }
    }
  }
  return { trees, grass };
}

export function vegetationLod(distance, trees, grass) {
  return {
    trees: distance < (trees ? 76 : 62),
      grass: distance < (grass ? 70 : 61),
  };
}
