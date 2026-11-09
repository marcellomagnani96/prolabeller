import type { FrameImage, Region, Tag, VideoInfo } from "../../../shared/types";

interface Props {
  frame: FrameImage | null;
  video: VideoInfo;
  regions: Region[];
  tags: Tag[];
}

/** Where to write a region's tag: centroid of its vertices (bounding-box centre for rectangles). */
function labelPosition(r: Region): { x: number; y: number } {
  if (r.type === "RECTANGLE" || r.points.length === 0) {
    return { x: r.boundingBox.left + r.boundingBox.width / 2, y: r.boundingBox.top + r.boundingBox.height / 2 };
  }
  const n = r.points.length;
  return { x: r.points.reduce((a, p) => a + p.x, 0) / n, y: r.points.reduce((a, p) => a + p.y, 0) / n };
}

/** The frame with VoTT regions drawn on top. SVG uses image pixel coordinates, like VoTT. */
export function FrameView({ frame, video, regions, tags }: Props) {
  const color = (name: string) => tags.find((t) => t.name === name)?.color ?? "#ffffff";
  const w = frame?.width ?? video.width;
  const h = frame?.height ?? video.height;
  return (
    <div className="frame-view">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet">
        {frame && <image href={`data:image/jpeg;base64,${frame.jpeg_b64}`} width={w} height={h} />}
        {regions.map((r) => {
          const c = color(r.tags[0] ?? "");
          const pts = r.points.map((p) => `${p.x},${p.y}`).join(" ");
          const at = labelPosition(r);
          return (
            <g key={r.id}>
              {r.type === "RECTANGLE" ? (
                <rect
                  x={r.boundingBox.left}
                  y={r.boundingBox.top}
                  width={r.boundingBox.width}
                  height={r.boundingBox.height}
                  fill={c}
                  fillOpacity={0.25}
                  stroke={c}
                  strokeWidth={3}
                />
              ) : (
                <polygon points={pts} fill={c} fillOpacity={0.25} stroke={c} strokeWidth={3} strokeLinejoin="round" />
              )}
              <text x={at.x} y={at.y} textAnchor="middle" dominantBaseline="middle" className="region-label" fill={c}>
                {r.tags.join(", ")}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
