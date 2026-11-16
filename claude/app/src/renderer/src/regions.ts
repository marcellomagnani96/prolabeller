// Pure helpers on regions and frames (no React, no engine): easy to test.
import { STATE_TAGGED, type FrameInfo, type Point, type ProjectSummary, type Region } from "../../shared/types";
import { boundingBox } from "./geometry";
import { isAnchor } from "./propagation";

const SHORTID = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";

/** Same shape as VoTT's region ids (shortid, 10 characters). */
export function newRegionId(random: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < 10; i++) s += SHORTID[Math.floor(random() * SHORTID.length)];
  return s;
}

/** A VoTT polygon region; keys in VoTT's order. */
export function makeRegion(tag: string, points: Point[], id: string = newRegionId()): Region {
  if (points.length < 3) throw new Error("a polygon needs at least 3 vertices");
  const pts = points.map((p) => ({ x: p.x, y: p.y }));
  return { id, type: "POLYGON", tags: [tag], boundingBox: boundingBox(pts), points: pts };
}

export function withPoints(region: Region, points: Point[]): Region {
  return { ...region, points: points.map((p) => ({ x: p.x, y: p.y })), boundingBox: boundingBox(points) };
}

export function withTag(region: Region, tag: string): Region {
  return { ...region, tags: [tag] };
}

/** The last frame with labels strictly before `t` (the source of copy-forward). */
export function lastLabelledBefore(frames: FrameInfo[], t: number): FrameInfo | null {
  let best: FrameInfo | null = null;
  for (const f of frames) {
    // propagated frames count only once accepted or corrected (isAnchor): C never copies an unchecked SAM frame
    if (f.state === STATE_TAGGED && isAnchor(f) && f.timestamp < t - 1e-6) {
      if (!best || f.timestamp > best.timestamp) best = f;
    }
  }
  return best;
}

/** Copies (new ids) of the source regions, optionally only those with one tag. */
export function copyRegions(source: Region[], onlyTag?: string): { regions: Region[]; copiedFrom: Record<string, string> } {
  const regions: Region[] = [];
  const copiedFrom: Record<string, string> = {};
  for (const r of source) {
    if (onlyTag && !r.tags.includes(onlyTag)) continue;
    const copy = { ...r, id: newRegionId(), points: r.points.map((p) => ({ ...p })), boundingBox: { ...r.boundingBox } };
    regions.push(copy);
    copiedFrom[copy.id] = r.id;
  }
  return { regions, copiedFrom };
}

/** The summary with one frame replaced/added (frames stay sorted by time). */
export function withFrame(summary: ProjectSummary, videoId: string, frame: FrameInfo): ProjectSummary {
  const others = (summary.frames[videoId] ?? []).filter((f) => f.id !== frame.id);
  const frames = [...others, frame].sort((a, b) => a.timestamp - b.timestamp);
  return { ...summary, frames: { ...summary.frames, [videoId]: frames } };
}
