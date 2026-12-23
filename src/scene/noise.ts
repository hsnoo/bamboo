const smooth = (t: number) => t * t * (3 - 2 * t);

/** Integer hashing keeps terrain identical across clients without a random dependency. */
function hash(x: number, z: number, seed: number) {
  let h = Math.imul(x, 0x45d9f3b) ^ Math.imul(z, 0x27d4eb2d) ^ seed;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function valueNoise2D(x: number, z: number, seed: number) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const u = smooth(x - ix), v = smooth(z - iz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

export function fractalNoise2D(x: number, z: number, seed: number) {
  return valueNoise2D(x, z, seed) * 0.57
    + valueNoise2D(x * 2.07 + 13.4, z * 2.07 - 8.2, seed + 41) * 0.28
    + valueNoise2D(x * 4.19 - 3.1, z * 4.19 + 17.7, seed + 97) * 0.15;
}
