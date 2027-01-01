/** Visible range in nanometres and the wavelengths a white beam is sampled at. */
export const LAMBDA_MIN = 380;
export const LAMBDA_MAX = 740;
export const SAMPLES = 32;
export const WAVELENGTHS: readonly number[] = Array.from(
  { length: SAMPLES },
  (_, i) => LAMBDA_MIN + ((LAMBDA_MAX - LAMBDA_MIN) * i) / (SAMPLES - 1),
);

export type Rgb = readonly [number, number, number];
export type Band = 'red' | 'green' | 'blue';

/** Filters, dichroic coatings and sensors share these bands. Amber (580 to 600 nm) is in none. */
export const BANDS: Record<Band, readonly [number, number]> = {
  red: [600, 741],
  green: [500, 580],
  blue: [380, 500],
};

export const inBand = (nm: number, band: Band): boolean => nm >= BANDS[band][0] && nm < BANDS[band][1];

const lobe = (nm: number, mean: number, below: number, above: number): number => {
  const t = (nm - mean) / (nm < mean ? below : above);
  return Math.exp(-0.5 * t * t);
};

/** CIE 1931 2° colour matching functions, multi-lobe fit by Wyman, Sloan and Shirley (2013). */
export const cieXyz = (nm: number): Rgb => [
  1.056 * lobe(nm, 599.8, 37.9, 31.0) + 0.362 * lobe(nm, 442.0, 16.0, 26.7) - 0.065 * lobe(nm, 501.1, 20.4, 26.2),
  0.821 * lobe(nm, 568.8, 46.9, 40.5) + 0.286 * lobe(nm, 530.9, 16.3, 31.1),
  1.217 * lobe(nm, 437.0, 11.8, 36.0) + 0.681 * lobe(nm, 459.0, 26.0, 13.8),
];

/** Linear sRGB. Spectral colours lie outside the sRGB gamut, so negative channels are cut to 0. */
const clippedRgb = (nm: number): Rgb => {
  const [x, y, z] = cieXyz(nm);
  return [
    Math.max(0, 3.2406 * x - 1.5372 * y - 0.4986 * z),
    Math.max(0, -0.9689 * x + 1.8758 * y + 0.0415 * z),
    Math.max(0, 0.0557 * x - 0.204 * y + 1.057 * z),
  ];
};

const sum = WAVELENGTHS.map(clippedRgb).reduce((a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]]);

/** Colour of one wavelength, scaled so that the average over all samples is exactly (1, 1, 1). */
export const spectralRgb = (nm: number): Rgb => {
  const c = clippedRgb(nm);
  return [(c[0] * SAMPLES) / sum[0], (c[1] * SAMPLES) / sum[1], (c[2] * SAMPLES) / sum[2]];
};

/** Colour of a laser line: same hue, strongest channel 1, so red + green + blue lasers give white. */
export const laserRgb = (nm: number): Rgb => {
  const c = spectralRgb(nm);
  const top = Math.max(...c);
  return [c[0] / top, c[1] / top, c[2] / top];
};

/** CSS colour of a wavelength, for swatches and sliders. */
export const cssColour = (nm: number): string => {
  const encode = (v: number): number => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
  return `rgb(${laserRgb(nm).map(encode).join(' ')})`;
};
