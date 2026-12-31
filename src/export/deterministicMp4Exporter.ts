import { MinimalMp4Muxer } from "./minimalMp4Muxer";

export interface DeterministicMp4Options {
  canvas: HTMLCanvasElement;
  svg: SVGSVGElement | null;
  durationS: number;
  fps: 24 | 30 | 60;
  bitrateBps: number;
  /** Advances the simulation to `timeS` and triggers a synchronous viewport redraw */
  seekToTime: (timeS: number) => void | Promise<void>;
  onProgress?: (frameIndex: number, totalFrames: number) => void;
  signal?: AbortSignal;
}

export interface DeterministicMp4Result {
  blob: Blob;
  mimeType: "video/mp4";
  extension: "mp4";
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  durationMs: number;
}

const H264_CODECS = ["avc1.4d002a", "avc1.42001f", "avc1.640028", "avc1.42E01E"];

export async function probeWebCodecsH264(width = 1280, height = 720): Promise<string | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return null;
  const w = Math.max(2, width - (width % 2));
  const h = Math.max(2, height - (height % 2));
  for (const codec of H264_CODECS) {
    try {
      const sup = await VideoEncoder.isConfigSupported({
        codec,
        width: w,
        height: h,
        bitrate: 6_000_000,
        framerate: 30,
        avc: { format: "avc" },
      } as VideoEncoderConfig);
      if (sup.supported) return codec;
    } catch { /* try next profile */ }
  }
  return null;
}

async function drawSvgOverlay(ctx: CanvasRenderingContext2D, svg: SVGSVGElement, w: number, h: number): Promise<void> {
  if (!svg.innerHTML.trim()) return;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(w));
  clone.setAttribute("height", String(h));
  clone.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const xml = new XMLSerializer().serializeToString(clone);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  await new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => { ctx.drawImage(img, 0, 0, w, h); resolve(); };
    img.onerror = () => resolve();
    img.src = url;
  });
}

const nextAnimationFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * Deterministic Offline H.264 MP4 Renderer (Tier 2):
 * Steps the simulation at exact `dt = 1 / fps`, composites WebGL canvas + 2D SVG overlay,
 * encodes via WebCodecs `VideoEncoder` (`avc1`), and muxes with `MinimalMp4Muxer` into a
 * universally playable `.mp4` with zero dropped frames even on heavy CAD/UXML scenes.
 */
export async function exportDeterministicMp4(opts: DeterministicMp4Options): Promise<DeterministicMp4Result> {
  const rawW = opts.canvas.width || opts.canvas.clientWidth || 1280;
  const rawH = opts.canvas.height || opts.canvas.clientHeight || 720;
  // H.264 requires even pixel dimensions
  const width = Math.max(2, rawW - (rawW % 2));
  const height = Math.max(2, rawH - (rawH % 2));
  const codec = await probeWebCodecsH264(width, height);
  if (!codec) throw new Error("WebCodecs H.264 VideoEncoder is unavailable in this browser.");

  const compCanvas = document.createElement("canvas");
  compCanvas.width = width;
  compCanvas.height = height;
  const ctx = compCanvas.getContext("2d");
  if (!ctx) throw new Error("2D composite canvas unavailable.");

  const muxer = new MinimalMp4Muxer({ width, height, timescale: 90000 });
  const frameDurationS = 1 / opts.fps;
  const frameDurationUs = Math.round(frameDurationS * 1_000_000);
  const totalFrames = Math.max(2, Math.round(opts.durationS * opts.fps));

  let encError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) {
        muxer.setDecoderDescription(meta.decoderConfig.description);
      }
      const buf = new Uint8Array(chunk.byteLength);
      chunk.copyTo(buf);
      muxer.addSample(buf, frameDurationS, chunk.type === "key");
    },
    error: (e) => { encError = e instanceof Error ? e : new Error(String(e)); },
  });

  encoder.configure({
    codec,
    width,
    height,
    bitrate: opts.bitrateBps,
    framerate: opts.fps,
    avc: { format: "avc" },
  } as VideoEncoderConfig);

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (opts.signal?.aborted) throw new Error("Export cancelled by user.");
      if (encError) throw encError;

      const t = i * frameDurationS;
      await opts.seekToTime(t);
      // The matching 3D frame is presented. Allow projected SVG labels to commit.
      await nextAnimationFrame();
      await nextAnimationFrame();

      if (opts.signal?.aborted) throw new Error("Export cancelled by user.");
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(opts.canvas, 0, 0, width, height);
      if (opts.svg) await drawSvgOverlay(ctx, opts.svg, width, height);

      const frame = new VideoFrame(compCanvas, { timestamp: Math.round(t * 1_000_000), duration: frameDurationUs });
      encoder.encode(frame, { keyFrame: i % opts.fps === 0 });
      frame.close();

      opts.onProgress?.(i + 1, totalFrames);
      // Backpressure guard so encoder queue stays bounded on heavy 60fps exports
      if (encoder.encodeQueueSize > 8) await encoder.flush();
    }

    await encoder.flush();
    if (opts.signal?.aborted) throw new Error("Export cancelled by user.");
    if (encError) throw encError;
  } finally {
    try { encoder.close(); } catch { /* noop */ }
  }

  const bytes = muxer.finalize();
  return {
    blob: new Blob([bytes.buffer as ArrayBuffer], { type: "video/mp4" }),
    mimeType: "video/mp4",
    extension: "mp4",
    width,
    height,
    fps: opts.fps,
    frameCount: muxer.sampleCount,
    durationMs: Math.round(opts.durationS * 1000),
  };
}
