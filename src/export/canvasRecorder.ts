export type VideoContainerPref = "auto" | "mp4" | "webm";

export interface RecordingFormatSupport {
  mediaRecorderAvailable: boolean;
  mp4Mime: string | null;
  webmMime: string | null;
  preferredMime: string | null;
  preferredExt: "mp4" | "webm" | null;
}

export interface RecordConfig {
  container: VideoContainerPref;
  fps: 24 | 30 | 60;
  videoBitsPerSecond: number;
  includeSvgOverlay: boolean;
  audioStream?: MediaStream | null;
}

export interface RecordingArtifact {
  blob: Blob;
  mimeType: string;
  extension: "mp4" | "webm";
  durationMs: number;
  width: number;
  height: number;
  fps: number;
  includedAudio: boolean;
  includedSvgOverlay: boolean;
}

const MP4_CANDIDATES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4;codecs=avc1.42E01E",
  "video/mp4;codecs=av01.0.04M.08",
  "video/mp4",
];

const WEBM_CANDIDATES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=vp8",
  "video/webm",
];

export function detectRecordingFormats(): RecordingFormatSupport {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return {
      mediaRecorderAvailable: false,
      mp4Mime: null,
      webmMime: null,
      preferredMime: null,
      preferredExt: null,
    };
  }
  const mp4Mime = MP4_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
  const webmMime = WEBM_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
  // Prefer WebM VP9 on Chromium/Firefox when reliable, or MP4 when requested/only option
  const preferredMime = webmMime ?? mp4Mime;
  const preferredExt = preferredMime ? (preferredMime.startsWith("video/mp4") ? "mp4" : "webm") : null;
  return {
    mediaRecorderAvailable: Boolean(preferredMime),
    mp4Mime,
    webmMime,
    preferredMime,
    preferredExt,
  };
}

export function resolveMimeType(pref: VideoContainerPref): { mimeType: string; ext: "mp4" | "webm" } | null {
  const sup = detectRecordingFormats();
  if (!sup.mediaRecorderAvailable) return null;
  if (pref === "mp4") {
    if (sup.mp4Mime) return { mimeType: sup.mp4Mime, ext: "mp4" };
    return null;
  }
  if (pref === "webm") {
    if (sup.webmMime) return { mimeType: sup.webmMime, ext: "webm" };
    return null;
  }
  if (sup.preferredMime && sup.preferredExt) {
    return { mimeType: sup.preferredMime, ext: sup.preferredExt };
  }
  return null;
}

function serializeSvgToDataUrl(svgEl: SVGSVGElement, width: number, height: number): string | null {
  if (!svgEl.innerHTML.trim()) return null;
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const xml = new XMLSerializer().serializeToString(clone);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = url;
  });
}

/** Captures a single crisp PNG compositing the viewport WebGL/2D canvas plus SVG overlay. */
export async function captureCompositePng(
  sourceCanvas: HTMLCanvasElement,
  overlaySvg: SVGSVGElement | null,
  filename: string
): Promise<Blob> {
  const w = sourceCanvas.width || sourceCanvas.clientWidth || 1280;
  const h = sourceCanvas.height || sourceCanvas.clientHeight || 720;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d");
  if (!ctx) throw new Error("2D context unavailable for PNG snapshot.");
  ctx.fillStyle = "#0b1220";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(sourceCanvas, 0, 0, w, h);

  if (overlaySvg) {
    const url = serializeSvgToDataUrl(overlaySvg, sourceCanvas.clientWidth || w, sourceCanvas.clientHeight || h);
    if (url) {
      try {
        const img = await loadImage(url);
        ctx.drawImage(img, 0, 0, w, h);
      } catch {
        // Proceed with raw canvas frame if SVG serialization fails
      }
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    out.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG encoding failed."))), "image/png");
  });
  triggerDownload(blob, filename.endsWith(".png") ? filename : `${filename}.png`);
  return blob;
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Real-time client-side composite video recorder (WebGL/2D canvas + crisp SVG overlay + optional Web Audio).
 * Uses native MediaRecorder with zero backend or FFmpeg server dependency.
 */
export class CanvasVideoRecorder {
  private recorder: MediaRecorder | null = null;
  private compCanvas: HTMLCanvasElement | null = null;
  private compCtx: CanvasRenderingContext2D | null = null;
  private rafId = 0;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private svgCacheImg: HTMLImageElement | null = null;
  private svgUpdating = false;
  private svgTick = 0;
  private activeMime = "";
  private activeExt: "mp4" | "webm" = "webm";
  private activeFps = 30;
  private activeAudio = false;
  private activeSvg = true;

  get isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === "recording";
  }

  start(
    sourceCanvas: HTMLCanvasElement,
    overlaySvg: SVGSVGElement | null,
    cfg: RecordConfig
  ): { mimeType: string; ext: "mp4" | "webm" } {
    if (this.isRecording) {
      throw new Error("Recorder is already active.");
    }
    const resolved = resolveMimeType(cfg.container);
    if (!resolved) {
      throw new Error(
        cfg.container === "mp4"
          ? "Browser MediaRecorder does not support MP4 recording; switch container to WebM or Auto."
          : "Browser MediaRecorder API is unavailable in this environment."
      );
    }

    const w = Math.max(2, (sourceCanvas.width || sourceCanvas.clientWidth || 1280) & ~1);
    const h = Math.max(2, (sourceCanvas.height || sourceCanvas.clientHeight || 720) & ~1);
    const comp = document.createElement("canvas");
    comp.width = w;
    comp.height = h;
    const ctx = comp.getContext("2d");
    if (!ctx) throw new Error("Failed to allocate composite 2D canvas.");

    this.compCanvas = comp;
    this.compCtx = ctx;
    this.chunks = [];
    this.svgCacheImg = null;
    this.svgUpdating = false;
    this.svgTick = 0;
    this.activeMime = resolved.mimeType;
    this.activeExt = resolved.ext;
    this.activeFps = cfg.fps;
    this.activeSvg = cfg.includeSvgOverlay;

    const pump = () => {
      if (!this.compCtx || !this.compCanvas) return;
      this.compCtx.fillStyle = "#0b1220";
      this.compCtx.fillRect(0, 0, w, h);
      this.compCtx.drawImage(sourceCanvas, 0, 0, w, h);

      if (cfg.includeSvgOverlay && overlaySvg) {
        this.svgTick++;
        if (!this.svgUpdating && this.svgTick % 3 === 0) {
          const url = serializeSvgToDataUrl(
            overlaySvg,
            sourceCanvas.clientWidth || w,
            sourceCanvas.clientHeight || h
          );
          if (url) {
            this.svgUpdating = true;
            loadImage(url)
              .then((img) => {
                this.svgCacheImg = img;
              })
              .catch(() => {})
              .finally(() => {
                this.svgUpdating = false;
              });
          } else {
            this.svgCacheImg = null;
          }
        }
        if (this.svgCacheImg) {
          this.compCtx.drawImage(this.svgCacheImg, 0, 0, w, h);
        }
      }
      this.rafId = requestAnimationFrame(pump);
    };
    pump();

    const stream = comp.captureStream(cfg.fps);
    this.activeAudio = false;
    if (cfg.audioStream) {
      for (const track of cfg.audioStream.getAudioTracks()) {
        stream.addTrack(track);
        this.activeAudio = true;
      }
    }

    const mr = new MediaRecorder(stream, {
      mimeType: resolved.mimeType,
      videoBitsPerSecond: cfg.videoBitsPerSecond,
    });
    mr.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
    };
    this.recorder = mr;
    this.startedAt = performance.now();
    mr.start(250);
    return resolved;
  }

  stop(): Promise<RecordingArtifact> {
    const mr = this.recorder;
    if (!mr) return Promise.reject(new Error("Recorder is not active."));
    return new Promise<RecordingArtifact>((resolve, reject) => {
      mr.onerror = (ev) => reject(ev);
      mr.onstop = () => {
        cancelAnimationFrame(this.rafId);
        const durationMs = Math.max(0, Math.round(performance.now() - this.startedAt));
        const blob = new Blob(this.chunks, { type: this.activeMime });
        const width = this.compCanvas?.width ?? 0;
        const height = this.compCanvas?.height ?? 0;
        this.recorder = null;
        this.compCanvas = null;
        this.compCtx = null;
        this.chunks = [];
        if (!blob.size) {
          reject(new Error("Recorder produced no media data. Try a longer recording."));
          return;
        }
        resolve({
          blob,
          mimeType: this.activeMime,
          extension: this.activeExt,
          durationMs,
          width,
          height,
          fps: this.activeFps,
          includedAudio: this.activeAudio,
          includedSvgOverlay: this.activeSvg,
        });
      };
      if (mr.state !== "inactive") mr.stop();
      else mr.onstop?.(new Event("stop"));
    });
  }
}
