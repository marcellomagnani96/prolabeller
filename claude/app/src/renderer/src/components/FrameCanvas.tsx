import { useEffect, useRef, useState } from "react";
import type { FrameImage, Point, Region, Tag } from "../../../shared/types";
import { clampPoint, dist, midpoints, nearestVertex, pointInPolygon, regionAt, simplifyClosed } from "../geometry";
import { BOX_MIN_DRAG_PX, normBox, type SeedInput } from "../seed";

export type Tool = "select" | "polygon" | "lasso" | "sam" | "grow";
export type CanvasSeedInput = SeedInput | { kind: "grow"; p: Point };

interface Props {
  frame: FrameImage | null;
  width: number; // video size = coordinate system of the regions
  height: number;
  regions: Region[];
  tags: Tag[];
  showRegions: boolean;
  tool: Tool;
  activeTag: string | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCreate: (points: Point[], tool: "polygon" | "lasso") => void;
  onChangePoints: (id: string, points: Point[], label: string) => void;
  onNeedTag: () => void;
  onInput: () => void;
  seed: { inputs: SeedInput[]; growSeed: Point | null; preview: Point[][] };
  onSeed: (input: CanvasSeedInput) => void;
  suspicious?: boolean; // a propagated frame flagged suspicious: red border
}

type Drag =
  | { kind: "vertex"; id: string; index: number; points: Point[] }
  | { kind: "move"; id: string; start: Point; orig: Point[]; points: Point[] }
  | { kind: "pan"; startClient: { x: number; y: number }; startView: View }
  | { kind: "box"; start: Point; end: Point; alt: boolean }
  // mouse released, edit sent to the engine: keep showing it until the new regions arrive
  | { kind: "pending"; id: string; points: Point[] };

interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

const HANDLE_PX = 6; // vertex handle radius on screen
const CLOSE_PX = 12; // click this close to the first vertex to close the polygon
const LASSO_STEP_PX = 2;
const LASSO_EPS_PX = 1.5; // lasso simplification tolerance (screen pixels)
const MAX_ZOOM = 16;

/** The frame, its regions and every mouse interaction. Coordinates are image pixels, like VoTT. */
export function FrameCanvas(props: Props) {
  const { frame, width, height, regions, tags, showRegions, tool, activeTag, selectedId } = props;
  const svg = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, w: width, h: height });
  const [draft, setDraft] = useState<Point[]>([]); // polygon being drawn
  const [cursor, setCursor] = useState<Point | null>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const [lasso, setLassoState] = useState<Point[] | null>(null);
  const lassoRef = useRef<Point[] | null>(null);
  const setLasso = (l: Point[] | null) => {
    lassoRef.current = l;
    setLassoState(l);
  };
  const [shiftDown, setShiftDown] = useState(false); // Shift held: the pan cursor shows

  const colorOf = (name: string) => tags.find((t) => t.name === name)?.color ?? "#ffffff";
  const drawColor = activeTag ? colorOf(activeTag) : "#ffffff";

  // Reset view when the video size changes; cancel drafts when the tool or the frame changes.
  useEffect(() => setView({ x: 0, y: 0, w: width, h: height }), [width, height]);
  useEffect(() => {
    setDraft([]);
    setLasso(null);
  }, [tool, frame?.t]);
  // The saved regions have arrived: stop showing the edit that was waiting for them. Only that; a drag in
  // progress (box, vertex, pan) must survive whatever re-renders the editor does.
  useEffect(() => {
    if (dragRef.current?.kind === "pending") setDrag(null);
  }, [regions]);
  useEffect(() => {
    if (drag?.kind !== "pending") return;
    const timer = setTimeout(() => setDrag(null), 2000); // save failed: show the real regions again
    return () => clearTimeout(timer);
  }, [drag]);

  /** Image pixels per screen pixel (for handle sizes and tolerances). */
  function k(): number {
    const m = svg.current?.getScreenCTM();
    return m ? 1 / m.a : 1;
  }

  function toImage(clientX: number, clientY: number): Point {
    const el = svg.current!;
    const pt = el.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const p = pt.matrixTransform(el.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  }

  function finishPolygon(points: Point[]) {
    if (points.length >= 3) props.onCreate(points, "polygon");
    setDraft([]);
  }

  // Keys that only make sense while drawing; captured before the editor's shortcuts.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.key === "Shift") setShiftDown(true); // Shift + drag pans the image
      if (e.key.toLowerCase() === "f" && !e.metaKey && !e.ctrlKey) {
        setView({ x: 0, y: 0, w: width, h: height });
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (draft.length === 0) return;
      if (e.key === "Enter") finishPolygon(draft);
      else if (e.key === "Backspace" || e.key === "Delete") setDraft((d) => d.slice(0, -1));
      else if (e.key === "Escape") setDraft([]);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShiftDown(false);
    };
    window.addEventListener("keydown", down, { capture: true });
    window.addEventListener("keyup", up, { capture: true });
    return () => {
      window.removeEventListener("keydown", down, { capture: true });
      window.removeEventListener("keyup", up, { capture: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, width, height]);

  function onWheel(e: React.WheelEvent) {
    // Trackpad: pinch arrives as a wheel event with ctrlKey (zoom); two fingers scroll in small, often fractional or
    // sideways steps (pan). A mouse wheel sends whole vertical notches and keeps zooming, as before.
    const pinch = e.ctrlKey;
    const trackpadScroll = !pinch && (e.deltaX !== 0 || !Number.isInteger(e.deltaY) || Math.abs(e.deltaY) < 40);
    if (trackpadScroll) {
      const box = (e.currentTarget as Element).getBoundingClientRect(); // read now: React clears currentTarget later
      const { deltaX, deltaY } = e;
      setView((v) => {
        const scale = Math.max(v.w / box.width, v.h / box.height); // image px per screen px (frame fitted inside)
        const x = Math.max(0, Math.min(width - v.w, v.x + deltaX * scale));
        const y = Math.max(0, Math.min(height - v.h, v.y + deltaY * scale));
        return { ...v, x, y };
      });
      return;
    }
    const p = toImage(e.clientX, e.clientY);
    const factor = Math.exp(e.deltaY * (pinch ? 0.01 : 0.0015));
    setView((v) => {
      const w = Math.max(width / MAX_ZOOM, Math.min(width, v.w * factor));
      const h = (w / width) * height;
      const x = Math.max(0, Math.min(width - w, p.x - ((p.x - v.x) * w) / v.w));
      const y = Math.max(0, Math.min(height - h, p.y - ((p.y - v.y) * h) / v.h));
      return { x, y, w, h };
    });
  }

  function onMouseDown(e: React.MouseEvent) {
    props.onInput();
    if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
      setDrag({ kind: "pan", startClient: { x: e.clientX, y: e.clientY }, startView: view });
      return;
    }
    if (e.button !== 0) return;
    const p = clampPoint(toImage(e.clientX, e.clientY), width, height);
    const s = k();

    if (tool === "sam") {
      setDrag({ kind: "box", start: p, end: p, alt: e.altKey });
      return;
    }
    if (tool === "grow") {
      props.onSeed({ kind: "grow", p });
      return;
    }

    if (tool === "polygon" || tool === "lasso") {
      if (!activeTag) {
        props.onNeedTag();
        return;
      }
      if (tool === "lasso") {
        setLasso([p]);
        return;
      }
      if (draft.length >= 3 && dist(p, draft[0]) <= CLOSE_PX * s) finishPolygon(draft);
      else setDraft((d) => [...d, p]);
      return;
    }

    // select tool
    const selected = regions.find((r) => r.id === selectedId);
    if (selected) {
      const v = nearestVertex(p, selected.points, HANDLE_PX * 1.5 * s);
      if (v !== null) {
        if (e.altKey) {
          if (selected.points.length > 3) {
            props.onChangePoints(selected.id, selected.points.filter((_, i) => i !== v), "Delete vertex");
          }
          return;
        }
        setDrag({ kind: "vertex", id: selected.id, index: v, points: selected.points });
        return;
      }
      const m = nearestVertex(p, midpoints(selected.points), HANDLE_PX * 1.5 * s);
      if (m !== null) {
        const points = [...selected.points.slice(0, m + 1), p, ...selected.points.slice(m + 1)];
        setDrag({ kind: "vertex", id: selected.id, index: m + 1, points });
        return;
      }
      if (pointInPolygon(p, selected.points)) {
        setDrag({ kind: "move", id: selected.id, start: p, orig: selected.points, points: selected.points });
        return;
      }
    }
    props.onSelect(showRegions ? regionAt(p, regions)?.id ?? null : null);
  }

  function onMouseMove(e: React.MouseEvent) {
    const p = toImage(e.clientX, e.clientY);
    setCursor(p);
    const drag = dragRef.current;
    const lasso = lassoRef.current;
    if ((!drag || drag.kind === "pending") && !lasso) return;
    props.onInput();
    const s = k();
    if (drag?.kind === "pan") {
      const dx = (e.clientX - drag.startClient.x) * s;
      const dy = (e.clientY - drag.startClient.y) * s;
      const v = drag.startView;
      setView({ ...v, x: Math.max(0, Math.min(width - v.w, v.x - dx)), y: Math.max(0, Math.min(height - v.h, v.y - dy)) });
    } else if (drag?.kind === "vertex") {
      const q = clampPoint(p, width, height);
      setDrag({ ...drag, points: drag.points.map((pt, i) => (i === drag.index ? q : pt)) });
    } else if (drag?.kind === "move") {
      const dx = p.x - drag.start.x;
      const dy = p.y - drag.start.y;
      setDrag({ ...drag, points: drag.orig.map((pt) => clampPoint({ x: pt.x + dx, y: pt.y + dy }, width, height)) });
    } else if (drag?.kind === "box") {
      setDrag({ ...drag, end: clampPoint(p, width, height) });
    } else if (lasso) {
      const q = clampPoint(p, width, height);
      if (dist(q, lasso[lasso.length - 1]) >= LASSO_STEP_PX * s) setLasso([...lasso, q]);
    }
  }

  function onMouseUp() {
    const drag = dragRef.current;
    const lasso = lassoRef.current;
    if (drag?.kind === "box") {
      const screenDist = dist(drag.start, drag.end) / k();
      if (screenDist >= BOX_MIN_DRAG_PX) props.onSeed({ kind: "box", box: normBox(drag.start, drag.end) });
      else props.onSeed({ kind: "point", p: drag.start, positive: !drag.alt });
      setDrag(null);
      return;
    }
    if (drag?.kind === "vertex") {
      props.onChangePoints(drag.id, drag.points, "Move vertex");
      setDrag({ kind: "pending", id: drag.id, points: drag.points });
    } else if (drag?.kind === "move") {
      if (drag.points !== drag.orig) {
        props.onChangePoints(drag.id, drag.points, "Move region");
        setDrag({ kind: "pending", id: drag.id, points: drag.points });
      } else setDrag(null);
    } else if (drag?.kind === "pan") setDrag(null);
    if (lasso) {
      const pts = simplifyClosed(lasso, LASSO_EPS_PX * k());
      if (pts.length >= 3) props.onCreate(pts, "lasso");
      setLasso(null);
    }
  }

  function onDoubleClick() {
    if (tool === "polygon" && draft.length >= 3) finishPolygon(draft);
  }

  // A button released outside the picture (over a toolbar, or outside the window) must end the drag too, or the
  // box / vertex / region / pan / lasso would stay "held" until the next click. A release on the picture itself is
  // handled by the SVG's own onMouseUp: not twice.
  const mouseUp = useRef(onMouseUp);
  mouseUp.current = onMouseUp;
  useEffect(() => {
    const up = (e: MouseEvent) => {
      if (svg.current?.contains(e.target as Node)) return;
      mouseUp.current();
    };
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, []);

  const s = svg.current ? k() : 1;
  const shown = showRegions ? regions : [];
  const livePoints = (r: Region) => (drag && "id" in drag && drag.id === r.id ? drag.points : r.points);
  const selected = shown.find((r) => r.id === selectedId) ?? null;
  const cursorStyle = drag?.kind === "pan" || shiftDown ? "grab" : tool === "select" ? "default" : "crosshair";

  return (
    <div className={`frame-view ${props.suspicious ? "suspicious" : ""}`} onWheel={onWheel}>
      <svg
        ref={svg}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ cursor: cursorStyle }}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={() => setCursor(null)}
        onDoubleClick={onDoubleClick}
      >
        {frame && <image href={`data:image/jpeg;base64,${frame.jpeg_b64}`} width={width} height={height} />}
        {shown.map((r) => {
          const c = colorOf(r.tags[0] ?? "");
          const pts = livePoints(r);
          const isSel = r.id === selectedId;
          const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
          const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
          return (
            <g key={r.id}>
              <polygon
                points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
                fill={c}
                fillOpacity={isSel ? 0.35 : 0.22}
                stroke={c}
                strokeWidth={(isSel ? 3 : 2) * s}
                strokeLinejoin="round"
              />
              <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle" className="region-label" fill={c}
                style={{ fontSize: 15 * s, strokeWidth: 3 * s }}>
                {r.tags.join(", ")}
              </text>
            </g>
          );
        })}
        {selected && tool === "select" && (
          <g>
            {midpoints(livePoints(selected)).map((p, i) => (
              <circle key={`m${i}`} cx={p.x} cy={p.y} r={HANDLE_PX * 0.6 * s} className="handle-mid" />
            ))}
            {livePoints(selected).map((p, i) => (
              <circle key={`v${i}`} cx={p.x} cy={p.y} r={HANDLE_PX * s} className="handle" />
            ))}
          </g>
        )}
        {draft.length > 0 && (
          <g>
            <polyline
              points={[...draft, ...(cursor ? [cursor] : [])].map((p) => `${p.x},${p.y}`).join(" ")}
              fill="none"
              stroke={drawColor}
              strokeWidth={2 * s}
              strokeDasharray={`${6 * s} ${4 * s}`}
            />
            {draft.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r={(i === 0 && draft.length >= 3 ? 1.6 : 1) * HANDLE_PX * 0.7 * s}
                fill={i === 0 ? drawColor : "#fff"} stroke="#000" strokeWidth={s} />
            ))}
          </g>
        )}
        {lasso && (
          <polyline points={lasso.map((p) => `${p.x},${p.y}`).join(" ")} fill={drawColor} fillOpacity={0.15}
            stroke={drawColor} strokeWidth={2 * s} />
        )}
        {props.seed.preview.map((poly, i) => (
          <polygon key={`pv${i}`} points={poly.map((p) => `${p.x},${p.y}`).join(" ")} fill={drawColor} fillOpacity={0.18}
            stroke={drawColor} strokeWidth={2 * s} strokeDasharray={`${6 * s} ${4 * s}`} strokeLinejoin="round" />
        ))}
        {props.seed.inputs.map((inp, i) =>
          inp.kind === "point" ? (
            <circle key={`sp${i}`} cx={inp.p.x} cy={inp.p.y} r={HANDLE_PX * 1.1 * s}
              className={inp.positive ? "seed-positive" : "seed-negative"} strokeWidth={1.5 * s} />
          ) : (
            <rect key={`sb${i}`} x={inp.box.x0} y={inp.box.y0} width={inp.box.x1 - inp.box.x0} height={inp.box.y1 - inp.box.y0}
              className="seed-box" strokeWidth={2 * s} strokeDasharray={`${8 * s} ${4 * s}`} />
          ),
        )}
        {drag?.kind === "box" && (() => {
          const b = normBox(drag.start, drag.end);
          return <rect x={b.x0} y={b.y0} width={b.x1 - b.x0} height={b.y1 - b.y0} className="seed-box" strokeWidth={2 * s} />;
        })()}
        {props.seed.growSeed && (
          <circle cx={props.seed.growSeed.x} cy={props.seed.growSeed.y} r={HANDLE_PX * 1.1 * s} className="seed-positive" strokeWidth={1.5 * s} />
        )}
      </svg>
      {view.w < width && <div className="zoom-badge">{(width / view.w).toFixed(1)}× · F to fit</div>}
    </div>
  );
}
