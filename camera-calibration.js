export const PAPER_THRESHOLDS = Object.freeze({
  minLuminance: 145,
  maxClippedRatio: 0.08,
  maxChannelSpread: 35,
  maxLuminanceStdDev: 42,
});

export const GAIN_LIMITS = Object.freeze({ min: 0.72, max: 1.28 });

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function samplePaper(image, rect, inset = 0.1) {
  const left = Math.floor((rect.x + rect.width * inset) * image.width);
  const top = Math.floor((rect.y + rect.height * inset) * image.height);
  const right = Math.ceil((rect.x + rect.width * (1 - inset)) * image.width);
  const bottom = Math.ceil((rect.y + rect.height * (1 - inset)) * image.height);
  let count = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumY = 0;
  let sumY2 = 0;
  let clipped = 0;

  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const i = (y * image.width + x) * 4;
      const r = image.data[i];
      const g = image.data[i + 1];
      const b = image.data[i + 2];
      const value = luminance(r, g, b);
      count += 1;
      sumR += r;
      sumG += g;
      sumB += b;
      sumY += value;
      sumY2 += value * value;
      if (r >= 250 || g >= 250 || b >= 250) clipped += 1;
    }
  }

  const meanLuminance = sumY / count;
  return {
    meanR: sumR / count,
    meanG: sumG / count,
    meanB: sumB / count,
    meanLuminance,
    clippedRatio: clipped / count,
    luminanceStdDev: Math.sqrt(Math.max(0, sumY2 / count - meanLuminance ** 2)),
  };
}

export function evaluatePaper(stats, thresholds = PAPER_THRESHOLDS) {
  if (stats.meanLuminance < thresholds.minLuminance) return { valid: false, reason: 'paper-too-dark' };
  if (stats.clippedRatio > thresholds.maxClippedRatio) return { valid: false, reason: 'paper-overexposed' };
  const spread = Math.max(stats.meanR, stats.meanG, stats.meanB) - Math.min(stats.meanR, stats.meanG, stats.meanB);
  if (spread > thresholds.maxChannelSpread) return { valid: false, reason: 'paper-not-neutral' };
  if (stats.luminanceStdDev > thresholds.maxLuminanceStdDev) return { valid: false, reason: 'paper-not-uniform' };
  return { valid: true, reason: null };
}

export function calculateWhiteBalanceGains(stats, limits = GAIN_LIMITS) {
  const target = (stats.meanR + stats.meanG + stats.meanB) / 3;
  return {
    r: clamp(target / stats.meanR, limits.min, limits.max),
    g: clamp(target / stats.meanG, limits.min, limits.max),
    b: clamp(target / stats.meanB, limits.min, limits.max),
  };
}

export function applyWhiteBalance(image, gains) {
  const data = new Uint8ClampedArray(image.data);
  for (let i = 0; i < data.length; i += 4) {
    data[i] *= gains.r;
    data[i + 1] *= gains.g;
    data[i + 2] *= gains.b;
  }
  return { data, width: image.width, height: image.height };
}
