// Pure logic of the seed tools (SAM prompt, log info, polygons → regions): no React, no engine.
import type { Point, Region, SeedStatus } from "../../shared/types";
import { makeRegion } from "./regions";

export const DETAIL_DEFAULT = 30;
export const DETAIL_MIN = 10;
export const DETAIL_MAX = 80;
export const TOLERANCE_DEFAULT = 15;
export const TOLERANCE_MIN = 2;
export const TOLERANCE_MAX = 60;
/** A mouse drag shorter than this (screen px) is a click, not a box. */
export const BOX_MIN_DRAG_PX = 5;

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type SeedInput = { kind: "point"; p: Point; positive: boolean } | { kind: "box"; box: Box };

/** Inputs in the order they were given (Backspace removes the last); at most one box. */
export interface SamPrompt {
  inputs: SeedInput[];
}

export const emptyPrompt: SamPrompt = { inputs: [] };

export function addInput(pr: SamPrompt, input: SeedInput): SamPrompt {
  const kept = input.kind === "box" ? pr.inputs.filter((i) => i.kind !== "box") : pr.inputs;
  return { inputs: [...kept, input] };
}

export function removeLast(pr: SamPrompt): SamPrompt {
  return { inputs: pr.inputs.slice(0, -1) };
}

export function samParams(pr: SamPrompt): { points: [number, number][]; labels: number[]; box: [number, number, number, number] | null } {
  const points: [number, number][] = [];
  const labels: number[] = [];
  let box: [number, number, number, number] | null = null;
  for (const i of pr.inputs) {
    if (i.kind === "point") {
      points.push([i.p.x, i.p.y]);
      labels.push(i.positive ? 1 : 0);
    } else box = [i.box.x0, i.box.y0, i.box.x1, i.box.y1];
  }
  return { points, labels, box };
}

export interface SamSeedInfo {
  positive: number;
  negative: number;
  box: boolean;
  wait_ms: number;
  model: string;
  device: string;
}

export function samSeedInfo(pr: SamPrompt, waitMs: number, model: string, device: string): SamSeedInfo {
  const pts = pr.inputs.filter((i) => i.kind === "point");
  return {
    positive: pts.filter((i) => i.positive).length,
    negative: pts.filter((i) => !i.positive).length,
    box: pr.inputs.some((i) => i.kind === "box"),
    wait_ms: Math.round(waitMs),
    model,
    device,
  };
}

export function normBox(a: Point, b: Point): Box {
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

export function polygonsToRegions(polygons: Point[][], tag: string): Region[] {
  return polygons.filter((p) => p.length >= 3).map((p) => makeRegion(tag, p));
}

/**
 * Grow log metric "adjustments": slider gestures, not onChange ticks. A drag (pointer down → up) that changed the
 * value is one adjustment however many values it passed through; a change with no pointer gesture around it
 * (keyboard) is one adjustment per step.
 */
export class AdjustmentCounter {
  count = 0;
  private pressed = false;
  private changed = false;

  press(): void {
    this.pressed = true;
    this.changed = false;
  }

  /** The slider value changed (call only while a seed exists). */
  change(): void {
    if (this.pressed) this.changed = true;
    else this.count++;
  }

  release(): void {
    if (this.pressed && this.changed) this.count++;
    this.pressed = false;
    this.changed = false;
  }

  reset(): void {
    this.count = 0;
    this.pressed = false;
    this.changed = false;
  }
}

/**
 * SAM log metric "wait_ms": the time the user waited after changing the prompt (click, ⌥click, box, Backspace).
 * A reply caused by moving the Detail slider answers the same prompt object again and is not counted.
 */
export class SamWaitMeter {
  ms = 0;
  private counted: SamPrompt | null = null;

  /** A reply for `prompt` arrived `elapsedMs` after its request was sent. */
  reply(prompt: SamPrompt, elapsedMs: number): void {
    if (prompt === this.counted) return;
    this.counted = prompt;
    this.ms += elapsedMs;
  }

  reset(): void {
    this.ms = 0;
    this.counted = null;
  }
}

/** Why SAM cannot be used right now (button title / hint), or null when it can. */
export function samDisabledReason(status: SeedStatus | null): string | null {
  if (!status) return null;
  if (!status.available) return "SAM is not installed: AI assistance (SAM tool, propagation) is off. Polygon, Lasso and Grow still work";
  if (status.state === "error") return `SAM could not be loaded (${status.error ?? "unknown error"}): AI assistance is off. Polygon, Lasso and Grow still work`;
  return null;
}

/** The remembered model size, unless that size is no longer installed: then "auto". */
export function usableSamSize(remembered: string, installed: string[]): string {
  return remembered === "auto" || installed.includes(remembered) ? remembered : "auto";
}

export type DeleteKeyAction = "undo-seed-input" | "delete-region" | "none";

/** What Delete/Backspace does: a region is only ever deleted with the Select tool (never from SAM/Grow). */
export function deleteKeyAction(tool: string, seedPending: boolean): DeleteKeyAction {
  if (tool === "sam" || tool === "grow") return seedPending ? "undo-seed-input" : "none";
  return tool === "select" ? "delete-region" : "none";
}
