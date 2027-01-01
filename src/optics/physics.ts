export type Glass = 'crown' | 'flint' | 'diamond' | 'water';

/**
 * Cauchy coefficients, n = a + b / λ² with λ in micrometres. Each pair reproduces the catalogue
 * index at 587.6 nm and the Abbe number (BK7 64.2, SF11 25.8, diamond 55.3, water 55.7).
 */
export const GLASSES: Record<Glass, { name: string; a: number; b: number }> = {
  crown: { name: 'BK7 crown', a: 1.50459, b: 0.004216 },
  flint: { name: 'SF11 dense flint', a: 1.73852, b: 0.015946 },
  diamond: { name: 'Synthetic diamond', a: 2.37864, b: 0.013418 },
  water: { name: 'Water', a: 1.32394, b: 0.003127 },
};

export const refractiveIndex = (glass: Glass, nm: number): number => {
  const um = nm / 1000;
  return GLASSES[glass].a + GLASSES[glass].b / (um * um);
};

/** Cosine of the refracted angle by Snell's law, or -1 when the light is totally reflected. */
export const refractedCos = (n1: number, n2: number, cosI: number): number => {
  const eta = n1 / n2;
  const sin2 = eta * eta * (1 - cosI * cosI);
  return sin2 >= 1 ? -1 : Math.sqrt(1 - sin2);
};

/** Share of unpolarized light reflected at an interface, (Rs + Rp) / 2. `cosT` is from refractedCos. */
export const reflectance = (n1: number, n2: number, cosI: number, cosT: number): number => {
  if (cosT < 0) return 1;
  const s = (n1 * cosI - n2 * cosT) / (n1 * cosI + n2 * cosT);
  const p = (n1 * cosT - n2 * cosI) / (n1 * cosT + n2 * cosI);
  return (s * s + p * p) / 2;
};

/** Thick-lens focal length for a lens with two equal radii. Negative for a diverging lens. */
export const lensFocalLength = (n: number, radius: number, thickness: number, converging: boolean): number => {
  const r = converging ? radius : -radius;
  return 1 / ((n - 1) * (2 / r - ((n - 1) * thickness) / (n * r * r)));
};
