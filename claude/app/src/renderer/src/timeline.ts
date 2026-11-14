// The VoTT frame grid: frame i of a video is at t = i / fps, rounded to 6 decimals.

const EPS = 1e-4;

export function indexToTime(index: number, fps: number): number {
  return +(index * (1 / fps)).toFixed(6);
}

export function timeToIndex(t: number, fps: number): number {
  return Math.round(t * fps);
}

/** Number of grid frames inside a video of the given duration (same rule as engine `grid`). */
export function frameCount(duration: number, fps: number): number {
  return Math.floor(duration * fps - EPS) + 1;
}

/** Nearest tagged index strictly before (dir -1) or after (dir +1) `current`; `tagged` sorted. */
export function neighbourTagged(tagged: number[], current: number, dir: 1 | -1): number | null {
  if (dir > 0) return tagged.find((i) => i > current) ?? null;
  for (let k = tagged.length - 1; k >= 0; k--) if (tagged[k] < current) return tagged[k];
  return null;
}
