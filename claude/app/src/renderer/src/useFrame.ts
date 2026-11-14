import { useEffect, useRef, useState } from "react";
import type { FrameImage } from "../../shared/types";
import { call } from "./engine";

const CACHE_SIZE = 40;

/**
 * Load the frame image for (video, t). While a request is in flight, only the most
 * recent wish is remembered: holding an arrow key never queues hundreds of decodes.
 */
export function useFrame(videoId: string | null, t: number, enabled: boolean) {
  const [frame, setFrame] = useState<{ key: string; image: FrameImage } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cache = useRef(new Map<string, FrameImage>());
  const inFlight = useRef(false);
  const wanted = useRef<{ videoId: string; t: number } | null>(null);

  useEffect(() => {
    if (!videoId || !enabled) return;
    wanted.current = { videoId, t };
    const key = `${videoId}@${t}`;
    const cached = cache.current.get(key);
    if (cached) {
      setFrame({ key, image: cached });
      return;
    }
    if (inFlight.current) return;

    const pump = async () => {
      inFlight.current = true;
      while (wanted.current) {
        const w = wanted.current;
        const k = `${w.videoId}@${w.t}`;
        try {
          const image = cache.current.get(k) ?? (await call<FrameImage>("get_frame", { video_id: w.videoId, t: w.t }));
          cache.current.set(k, image);
          if (cache.current.size > CACHE_SIZE) cache.current.delete(cache.current.keys().next().value!);
          setError(null);
          if (wanted.current === w) {
            setFrame({ key: k, image });
            wanted.current = null;
          }
        } catch (e) {
          setError((e as Error).message);
          if (wanted.current === w) wanted.current = null;
        }
      }
      inFlight.current = false;
    };
    void pump();
  }, [videoId, t, enabled]);

  return { frame: frame?.image ?? null, loadedKey: frame?.key ?? null, error };
}
