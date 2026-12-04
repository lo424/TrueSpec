import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

export interface ImageComparison {
  sameSize: boolean;
  width: number;
  height: number;
  /** Changed pixels ÷ total pixels (0–1). 1 when the sizes differ. */
  diffRatio: number;
  changedPixels: number;
  /** PNG highlighting changed pixels in red over a faded copy of the baseline (absent if sizes differ). */
  diffPng?: Buffer;
}

/** Pixel comparison of two PNGs. `threshold` is pixelmatch's per-pixel colour tolerance (0 = exact, 1 = anything). */
export function compareImages(baseline: Buffer, actual: Buffer, threshold = 0.1): ImageComparison {
  const a = PNG.sync.read(baseline);
  const b = PNG.sync.read(actual);
  if (a.width !== b.width || a.height !== b.height) {
    return { sameSize: false, width: b.width, height: b.height, diffRatio: 1, changedPixels: b.width * b.height };
  }
  const diff = new PNG({ width: a.width, height: a.height });
  const changed = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold, alpha: 0.25, includeAA: false });
  return { sameSize: true, width: a.width, height: a.height, diffRatio: changed / (a.width * a.height), changedPixels: changed, diffPng: PNG.sync.write(diff) };
}
