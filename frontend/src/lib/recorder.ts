/**
 * Browser recording engine.
 *
 * - Screen: navigator.mediaDevices.getDisplayMedia
 * - Camera / microphone: navigator.mediaDevices.getUserMedia
 * - Screen recordings are drawn onto a <canvas> (camera as a draggable bubble) and the canvas
 *   is captured as the output video track. Because the recorder only sees the canvas, more
 *   screens / windows / tabs can be added and switched between mid-recording (like OBS scenes).
 * - Microphone + system audio go through a Web Audio mixer (live volume, mute, level meters).
 * - Encoding: MediaRecorder.
 */

export type Mode = "screen" | "camera" | "screen_camera";
export type Resolution = "720p" | "1080p" | "1440p";
export type DisplaySurface = "any" | "monitor" | "window" | "browser";

export interface OverlayOptions {
  visible: boolean;
  /** Centre of the camera bubble, as a fraction of the frame (0..1). Drag to move. */
  x: number;
  y: number;
  size: "small" | "medium" | "large";
  shape: "circle" | "rounded" | "square";
  mirror: boolean;
}

export interface RecorderOptions {
  mode: Mode;
  resolution: Resolution;
  fps: number;
  displaySurface: DisplaySurface;
  mic: boolean;
  micDeviceId?: string;
  noiseSuppression: boolean;
  systemAudio: boolean;
  cameraDeviceId?: string;
  mimeType: string;
  overlay: OverlayOptions;
  decorations: Decorations;
}

/** Things drawn on top of every frame (OBS "sources"): a title banner, a logo, the privacy-screen text. */
export interface Decorations {
  title: {
    enabled: boolean;
    text: string;
    subtitle: string;
    position: "bottom-left" | "top-left" | "bottom-center";
  };
  logo: {
    enabled: boolean;
    /** Image as a data: URL (resized when picked, so it fits in settings storage). */
    src: string;
    corner: "top-left" | "top-right" | "bottom-left" | "bottom-right";
    /** Width as a fraction of the frame width. */
    size: number;
    opacity: number;
  };
  /** Text on the privacy / "be right back" scene. */
  brbText: string;
}

export const DEFAULT_DECORATIONS: Decorations = {
  title: { enabled: false, text: "", subtitle: "", position: "bottom-left" },
  logo: { enabled: false, src: "", corner: "top-right", size: 0.12, opacity: 0.9 },
  brbText: "Be right back",
};

/** Drawing tools leave strokes; pointer tools (laser, spotlight) follow the pointer and show click ripples. */
export type PenTool = "pen" | "highlighter" | "laser" | "spotlight";
export type PointerTool = Extract<PenTool, "laser" | "spotlight">;
export const isPointerTool = (t: PenTool | null): t is PointerTool => t === "laser" || t === "spotlight";

interface Stroke {
  tool: PenTool;
  color: string;
  /** Flat list of x,y pairs as fractions of the frame (0..1). */
  points: number[];
  /** When the stroke was finished (performance.now), for auto-fade. */
  doneAt?: number;
}

const BRAND = "#ef4444";
const FONT = '"Inter", "Noto Sans Khmer", "Khmer OS Siemreap", "Leelawadee UI", "Khmer UI", system-ui, sans-serif';
/** Auto-fading drawings stay this long, then fade out over FADE_OUT_MS. */
const STROKE_LIFE_MS = 3000;
const STROKE_FADE_OUT_MS = 600;
/** How long the laser's trail stays visible, and how long a click ripple lasts. */
const LASER_TRAIL_MS = 260;
const RIPPLE_MS = 550;

interface Ripple {
  x: number;
  y: number;
  color: string;
  at: number;
}

export interface RecordingResult {
  blob: Blob;
  durationSec: number;
  width: number;
  height: number;
  mimeType: string;
}

export const RESOLUTIONS: Record<Resolution, { w: number; h: number; bitrate: number }> = {
  "720p": { w: 1280, h: 720, bitrate: 5_000_000 },
  "1080p": { w: 1920, h: 1080, bitrate: 8_000_000 },
  "1440p": { w: 2560, h: 1440, bitrate: 14_000_000 },
};

/** Camera bubble width as a fraction of the frame width. */
export const OVERLAY_SIZE = { small: 0.16, medium: 0.22, large: 0.3 } as const;

export function overlayAspect(shape: OverlayOptions["shape"]): number {
  return shape === "rounded" ? 4 / 3 : 1;
}

export interface FormatOption {
  id: "webm" | "mp4";
  label: string;
  mimeType: string;
}

/** Container/codec combinations the current browser can record. */
export function getSupportedFormats(): FormatOption[] {
  if (typeof MediaRecorder === "undefined") return [];
  const candidates: FormatOption[] = [
    // MP4 first: it plays in Telegram, WhatsApp and on phones; WebM does not
    { id: "mp4", label: "MP4 (H.264) - best for sharing", mimeType: "video/mp4;codecs=avc1,mp4a.40.2" },
    { id: "mp4", label: "MP4 (H.264) - best for sharing", mimeType: "video/mp4;codecs=avc1.640028,mp4a.40.2" },
    { id: "mp4", label: "MP4", mimeType: "video/mp4" },
    { id: "webm", label: "WebM (VP9)", mimeType: "video/webm;codecs=vp9,opus" },
    { id: "webm", label: "WebM (VP8)", mimeType: "video/webm;codecs=vp8,opus" },
    { id: "webm", label: "WebM", mimeType: "video/webm" },
  ];
  const out: FormatOption[] = [];
  for (const c of candidates) {
    // keep only the best option per container
    if (out.some((o) => o.id === c.id)) continue;
    if (MediaRecorder.isTypeSupported(c.mimeType)) out.push(c);
  }
  return out;
}

export function isRecordingSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== "undefined"
  );
}

export function isScreenCaptureSupported(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;
}

/**
 * A timer that keeps ticking while the tab is in the background
 * (requestAnimationFrame and main-thread timers get throttled there,
 * which would freeze the composited video).
 */
function createTicker(fps: number, cb: () => void): () => void {
  const code =
    "let id; onmessage = (e) => { clearInterval(id); if (e.data > 0) id = setInterval(() => postMessage(0), e.data); };";
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  const worker = new Worker(url);
  worker.onmessage = cb;
  worker.postMessage(1000 / fps);
  return () => {
    worker.terminate();
    URL.revokeObjectURL(url);
  };
}

async function streamToVideo(stream: MediaStream): Promise<HTMLVideoElement> {
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.srcObject = stream;
  await v.play();
  if (!v.videoWidth) {
    await new Promise<void>((resolve) =>
      v.addEventListener("loadedmetadata", () => resolve(), { once: true }),
    );
  }
  return v;
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Source crop rectangle that fills `aspect` from the centre of the video. */
function coverCrop(vw: number, vh: number, aspect: number): [number, number, number, number] {
  if (vw / vh > aspect) {
    const sw = vh * aspect;
    return [(vw - sw) / 2, 0, sw, vh];
  }
  const sh = vw / aspect;
  return [0, (vh - sh) / 2, vw, sh];
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  v: HTMLVideoElement,
  src: [number, number, number, number],
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  mirror: boolean,
) {
  const [sx, sy, sw, sh] = src;
  if (mirror) {
    ctx.save();
    ctx.translate(dx + dw, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(v, sx, sy, sw, sh, 0, 0, dw, dh);
    ctx.restore();
  } else {
    ctx.drawImage(v, sx, sy, sw, sh, dx, dy, dw, dh);
  }
}

/** A scene the recording can show: one shared screen / window / tab, or the camera full-frame. */
export interface SceneInfo {
  id: string;
  label: string;
  kind: "screen" | "camera";
  stream: MediaStream;
  /** Can this source be closed from the scenes panel? */
  removable: boolean;
}

export interface AudioLevels {
  mic: number | null;
  system: number | null;
}

interface ScreenSource {
  id: string;
  label: string;
  stream: MediaStream;
  video: HTMLVideoElement;
  /** This screen's own audio (tab / system sound), audible only while it is the live scene. */
  gain?: GainNode;
}

export const CAMERA_SCENE = "camera";
/** Privacy screen ("be right back"): hides everything that is shared. */
export const BRB_SCENE = "brb";
/** Cross-fade length when switching scenes, like OBS's default "Fade" transition. */
const FADE_MS = 300;

export class RecordingSession {
  private opts: RecorderOptions;
  private sources: MediaStream[] = [];
  private screens: ScreenSource[] = [];
  private screenCount = 0;
  private active = "";
  private prev?: string;
  private fadeStart = 0;
  private camVideo?: HTMLVideoElement;
  private camStream?: MediaStream;
  private ctx2d?: CanvasRenderingContext2D;
  private stopTicker?: () => void;
  private audioCtx?: AudioContext;
  private audioDest?: MediaStreamAudioDestinationNode;
  private micGain?: GainNode;
  private systemBus?: GainNode;
  private micAnalyser?: AnalyserNode;
  private systemAnalyser?: AnalyserNode;
  private levelBuf?: Float32Array<ArrayBuffer>;
  private recorder?: MediaRecorder;
  private chunks: Blob[] = [];
  private stopped?: Promise<Blob>;
  private finishing?: Promise<RecordingResult>;
  private startedAt = 0;
  private pausedAt = 0;
  private pausedTotal = 0;
  private cleanedUp = false;
  private logoImg?: HTMLImageElement;
  private logoSrc = "";
  private strokes: Stroke[] = [];
  private drawingStroke?: Stroke;
  private autoFade = true;
  private pointer?: { tool: PointerTool; color: string; trail: { x: number; y: number; at: number }[] };
  private ripples: Ripple[] = [];

  output?: MediaStream;
  width = 0;
  height = 0;
  /** Called when recording can't continue (the last shared screen or the camera was closed). */
  onSourceEnded?: () => void;
  /** Called when scenes are added, removed or switched. */
  onScenesChange?: () => void;

  constructor(opts: RecorderOptions) {
    this.opts = { ...opts, overlay: { ...opts.overlay } };
    this.loadLogo();
  }

  /** Change the title banner / logo / privacy text, live. */
  updateDecorations(d: Decorations) {
    this.opts.decorations = d;
    this.loadLogo();
  }

  private loadLogo() {
    const src = this.opts.decorations.logo.src;
    if (src === this.logoSrc) return;
    this.logoSrc = src;
    this.logoImg = undefined;
    if (!src) return;
    const img = new Image();
    img.onload = () => {
      if (this.logoSrc === src) this.logoImg = img;
    };
    img.src = src;
  }

  // ------------------------------------------------------------------ drawing (pen / highlighter)

  /** Start a stroke at (x, y), given as fractions of the frame. */
  beginStroke(tool: PenTool, color: string, x: number, y: number) {
    this.drawingStroke = { tool, color, points: [x, y] };
    this.strokes.push(this.drawingStroke);
  }

  extendStroke(x: number, y: number) {
    const st = this.drawingStroke;
    if (!st) return;
    const n = st.points.length;
    // skip sub-pixel moves
    if (Math.abs(st.points[n - 2] - x) + Math.abs(st.points[n - 1] - y) < 0.0015) return;
    st.points.push(x, y);
  }

  endStroke() {
    if (this.drawingStroke) this.drawingStroke.doneAt = performance.now();
    this.drawingStroke = undefined;
  }

  undoStroke() {
    this.strokes.pop();
    this.drawingStroke = undefined;
  }

  clearStrokes() {
    this.strokes = [];
    this.drawingStroke = undefined;
  }

  // ------------------------------------------------------------------ pointer tools (laser / spotlight)

  /** Move the laser dot or spotlight to (x, y) as fractions of the frame; null hides it. */
  movePointer(tool: PointerTool | null, color: string, x = 0, y = 0) {
    if (!tool) {
      this.pointer = undefined;
      return;
    }
    const now = performance.now();
    if (!this.pointer || this.pointer.tool !== tool) this.pointer = { tool, color, trail: [] };
    this.pointer.color = color;
    this.pointer.trail.push({ x, y, at: now });
    this.pointer.trail = this.pointer.trail.filter((p) => now - p.at < LASER_TRAIL_MS);
  }

  /** Show an expanding ring at (x, y), so viewers can see where you clicked. */
  clickRipple(x: number, y: number, color: string) {
    this.ripples.push({ x, y, color, at: performance.now() });
  }

  /** When on, each drawing disappears a few seconds after you finish it. */
  setAutoFade(on: boolean) {
    this.autoFade = on;
    if (on) {
      const now = performance.now();
      for (const st of this.strokes) if (st.doneAt) st.doneAt = now;
    }
  }

  get state(): RecordingState | "idle" {
    return this.recorder?.state ?? "idle";
  }

  /** Change the camera bubble while recording (only affects screen + camera mode). */
  updateOverlay(overlay: OverlayOptions) {
    this.opts.overlay = { ...overlay };
  }

  // ------------------------------------------------------------------ scenes

  /** Scenes you can switch between. Empty in camera-only mode (nothing to switch). */
  getScenes(): SceneInfo[] {
    const removable = this.screens.length > 1 || this.opts.mode === "camera";
    const list: SceneInfo[] = this.screens.map((s) => ({
      id: s.id,
      label: s.label,
      kind: "screen",
      stream: s.stream,
      removable,
    }));
    if (this.camStream) {
      list.push({ id: CAMERA_SCENE, label: "Camera", kind: "camera", stream: this.camStream, removable: false });
    }
    return list;
  }

  get activeScene(): string {
    return this.active;
  }

  /** Switch the live scene (with a short cross-fade). The recording keeps running. */
  setActiveScene(id: string) {
    if (id === this.active || this.cleanedUp) return;
    const valid =
      id === BRB_SCENE ? !!this.ctx2d : id === CAMERA_SCENE ? !!this.camVideo : this.screens.some((s) => s.id === id);
    if (!valid) return;
    this.prev = this.active;
    this.fadeStart = performance.now();
    this.active = id;
    // A screen's audio follows its picture; other scenes keep the last screen's audio.
    if (id !== CAMERA_SCENE && id !== BRB_SCENE) this.routeScreenAudio(id);
    this.onScenesChange?.();
  }

  /**
   * Share another screen, window or tab and switch to it. Must be called from a click
   * (the browser shows its picker). The new source stays available as a scene.
   */
  async addScreen(): Promise<void> {
    if (this.cleanedUp || !this.ctx2d) throw new Error("Not recording");
    const src = await this.captureScreen("any");
    if (this.cleanedUp) {
      this.disposeScreen(src);
      return;
    }
    this.screens.push(src);
    this.setActiveScene(src.id);
    this.onScenesChange?.();
  }

  /**
   * Stop sharing one source. In screen modes the last shared screen can't be removed (stop the
   * recording instead); in camera mode, screens are extras and the camera takes over.
   */
  removeScreen(id: string) {
    const src = this.screens.find((s) => s.id === id);
    const cameraMode = this.opts.mode === "camera";
    if (!src || (this.screens.length < 2 && !cameraMode)) return;
    this.screens = this.screens.filter((s) => s !== src);
    if (this.active === id) {
      const next = this.screens[this.screens.length - 1];
      this.setActiveScene(next ? next.id : CAMERA_SCENE);
    }
    if (this.prev === id) this.prev = undefined;
    this.disposeScreen(src);
    this.onScenesChange?.();
  }

  private handleScreenEnded(id: string) {
    if (this.cleanedUp || !this.screens.some((s) => s.id === id)) return;
    if (this.screens.length < 2 && this.opts.mode !== "camera") {
      this.onSourceEnded?.(); // browser's "Stop sharing" on the only screen = stop recording
      return;
    }
    this.removeScreen(id);
  }

  private async captureScreen(surface: DisplaySurface): Promise<ScreenSource> {
    const { fps } = this.opts;
    const res = RESOLUTIONS[this.opts.resolution];
    const video: MediaTrackConstraints & { displaySurface?: string } = {
      frameRate: { ideal: fps, max: fps },
      width: { ideal: res.w, max: res.w },
      height: { ideal: res.h, max: res.h },
    };
    if (surface !== "any") video.displaySurface = surface;
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video,
      audio: this.opts.systemAudio,
      selfBrowserSurface: "exclude",
      surfaceSwitching: "include",
      systemAudio: this.opts.systemAudio ? "include" : "exclude",
    } as DisplayMediaStreamOptions);
    const track = stream.getVideoTracks()[0];
    const n = ++this.screenCount;
    const kind = (track?.getSettings() as { displaySurface?: string } | undefined)?.displaySurface;
    const label = kind === "window" ? `Window ${n}` : kind === "browser" ? `Tab ${n}` : `Screen ${n}`;
    let video2: HTMLVideoElement;
    try {
      video2 = await streamToVideo(stream);
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      throw err;
    }
    const src: ScreenSource = { id: `screen-${n}`, label, stream, video: video2 };
    track?.addEventListener("ended", () => this.handleScreenEnded(src.id));
    const audio = stream.getAudioTracks();
    if (this.audioCtx && this.systemBus && audio.length) {
      src.gain = this.audioCtx.createGain();
      src.gain.gain.value = 0;
      this.audioCtx.createMediaStreamSource(new MediaStream(audio)).connect(src.gain).connect(this.systemBus);
    }
    return src;
  }

  private disposeScreen(src: ScreenSource) {
    src.stream.getTracks().forEach((t) => t.stop());
    src.gain?.disconnect();
    src.video.srcObject = null;
  }

  private routeScreenAudio(activeId: string) {
    const now = this.audioCtx?.currentTime ?? 0;
    for (const s of this.screens) s.gain?.gain.setTargetAtTime(s.id === activeId ? 1 : 0, now, 0.05);
  }

  // ------------------------------------------------------------------ audio mixer

  /** Microphone volume, 0 = muted, 1 = normal, up to 2 = boosted. */
  setMicVolume(v: number) {
    if (this.micGain && this.audioCtx) this.micGain.gain.setTargetAtTime(v, this.audioCtx.currentTime, 0.02);
  }

  /** System / tab audio volume, 0 = muted, 1 = normal, up to 2 = boosted. */
  setSystemVolume(v: number) {
    if (this.systemBus && this.audioCtx) this.systemBus.gain.setTargetAtTime(v, this.audioCtx.currentTime, 0.02);
  }

  /** Current levels after the volume sliders, 0..1 (null when that input isn't recorded). */
  getLevels(): AudioLevels {
    return {
      mic: this.opts.mic ? this.level(this.micAnalyser) : null,
      system: this.opts.systemAudio && this.opts.mode !== "camera" ? this.level(this.systemAnalyser) : null,
    };
  }

  private level(a?: AnalyserNode): number {
    if (!a) return 0;
    if (!this.levelBuf || this.levelBuf.length !== a.fftSize) this.levelBuf = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(this.levelBuf);
    let sum = 0;
    for (const v of this.levelBuf) sum += v * v;
    const db = 20 * Math.log10(Math.sqrt(sum / this.levelBuf.length) + 1e-9);
    return Math.min(1, Math.max(0, (db + 60) / 60)); // -60 dB .. 0 dB
  }

  private buildAudioGraph() {
    const ctx = new AudioContext();
    this.audioCtx = ctx;
    const dest = ctx.createMediaStreamDestination();
    this.audioDest = dest;
    const bus = (): [GainNode, AnalyserNode] => {
      const g = ctx.createGain();
      const a = ctx.createAnalyser();
      a.fftSize = 1024;
      g.connect(dest);
      g.connect(a);
      return [g, a];
    };
    [this.micGain, this.micAnalyser] = bus();
    [this.systemBus, this.systemAnalyser] = bus();
  }

  // ------------------------------------------------------------------ setup

  /** Ask for permissions and build the output stream. Returns a stream for live preview. */
  async prepare(): Promise<MediaStream> {
    const { mode, fps, resolution } = this.opts;
    const res = RESOLUTIONS[resolution];
    try {
      // Every audio input goes through one mixer, so sources added later can join it
      if (this.opts.mic || this.opts.systemAudio) this.buildAudioGraph();

      if (mode !== "camera") {
        const first = await this.captureScreen(this.opts.displaySurface);
        this.screens.push(first);
        this.active = first.id;
        if (first.gain) first.gain.gain.value = 1;
      }

      if (mode !== "screen") {
        const camRes = mode === "camera" ? res : RESOLUTIONS["720p"];
        const cam = await navigator.mediaDevices.getUserMedia({
          video: {
            deviceId: this.opts.cameraDeviceId ? { exact: this.opts.cameraDeviceId } : undefined,
            width: { ideal: camRes.w },
            height: { ideal: camRes.h },
            frameRate: { ideal: fps },
          },
        });
        this.sources.push(cam);
        this.camStream = cam;
        cam.getVideoTracks()[0]?.addEventListener("ended", () => this.onSourceEnded?.());
        if (mode === "camera") this.active = CAMERA_SCENE;
      }

      if (this.opts.mic) {
        const mic = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: this.opts.micDeviceId ? { exact: this.opts.micDeviceId } : undefined,
            echoCancellation: true,
            noiseSuppression: this.opts.noiseSuppression,
            autoGainControl: true,
          },
        });
        this.sources.push(mic);
        if (this.audioCtx && this.micGain) this.audioCtx.createMediaStreamSource(mic).connect(this.micGain);
      }

      // ---- video ----
      // Everything goes through a canvas, so sources can be switched and overlays / drawings added.
      let videoTrack: MediaStreamTrack;
      {
        if (this.camStream) this.camVideo = await streamToVideo(this.camStream);
        const base = (this.screens[0]?.video ?? this.camVideo)!;
        this.width = even(base.videoWidth || res.w);
        this.height = even(base.videoHeight || res.h);
        const canvas = document.createElement("canvas");
        canvas.width = this.width;
        canvas.height = this.height;
        this.ctx2d = canvas.getContext("2d", { alpha: false })!;
        this.draw();
        videoTrack = canvas.captureStream(fps).getVideoTracks()[0];
        this.stopTicker = createTicker(fps, this.draw);
      }

      // ---- audio ----
      const audioTrack = this.audioDest?.stream.getAudioTracks()[0];
      void this.audioCtx?.resume();

      this.output = new MediaStream(audioTrack ? [videoTrack, audioTrack] : [videoTrack]);
      return this.output;
    } catch (err) {
      this.cleanup();
      throw err;
    }
  }

  // ------------------------------------------------------------------ compositor

  private sceneVideo(id: string | undefined): HTMLVideoElement | undefined {
    if (!id || id === BRB_SCENE) return undefined;
    const v = id === CAMERA_SCENE ? this.camVideo : this.screens.find((s) => s.id === id)?.video;
    return v && v.videoWidth ? v : undefined;
  }

  /** Paint one scene over the whole frame (opaque, so it cross-fades cleanly). */
  private drawScene(ctx: CanvasRenderingContext2D, id: string) {
    const W = this.width;
    const H = this.height;
    if (id === BRB_SCENE) {
      this.drawPrivacy(ctx);
      return;
    }
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    const v = this.sceneVideo(id);
    if (!v) return;
    if (id === CAMERA_SCENE) {
      drawFrame(ctx, v, coverCrop(v.videoWidth, v.videoHeight, W / H), 0, 0, W, H, this.opts.overlay.mirror);
    } else {
      // Fit inside the frame (windows can change size, screens can differ in size)
      const s = Math.min(W / v.videoWidth, H / v.videoHeight);
      const dw = v.videoWidth * s;
      const dh = v.videoHeight * s;
      ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }
  }

  private drawBubble(ctx: CanvasRenderingContext2D, cv: HTMLVideoElement) {
    const W = this.width;
    const H = this.height;
    const o = this.opts.overlay;
    const aspect = overlayAspect(o.shape);
    const w = Math.round(W * OVERLAY_SIZE[o.size]);
    const h = Math.round(w / aspect);
    // free position (centre), kept fully inside the frame
    const x = Math.round(Math.min(Math.max(o.x * W - w / 2, 0), W - w));
    const y = Math.round(Math.min(Math.max(o.y * H - h / 2, 0), H - h));

    ctx.save();
    ctx.beginPath();
    if (o.shape === "circle") ctx.arc(x + w / 2, y + h / 2, w / 2, 0, Math.PI * 2);
    else if (o.shape === "rounded") ctx.roundRect(x, y, w, h, w * 0.08);
    else ctx.rect(x, y, w, h);
    ctx.save();
    ctx.clip();
    drawFrame(ctx, cv, coverCrop(cv.videoWidth, cv.videoHeight, aspect), x, y, w, h, o.mirror);
    ctx.restore();
    ctx.lineWidth = Math.max(2, w * 0.012);
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.stroke();
    ctx.restore();
  }

  private draw = () => {
    const ctx = this.ctx2d;
    if (!ctx) return;
    let t = 1;
    if (this.prev !== undefined) {
      t = Math.min(1, (performance.now() - this.fadeStart) / FADE_MS);
      if (t >= 1 || (this.prev !== BRB_SCENE && !this.sceneVideo(this.prev))) this.prev = undefined;
    }

    if (this.prev !== undefined) {
      this.drawScene(ctx, this.prev);
      ctx.globalAlpha = t;
    }
    this.drawScene(ctx, this.active);
    ctx.globalAlpha = 1;

    // Camera bubble over screen scenes (fades in/out with a switch to/from the camera scene)
    const cv = this.camVideo;
    const isScreen = (id?: string) => !!id && id !== CAMERA_SCENE && id !== BRB_SCENE;
    if (cv && cv.videoWidth && this.opts.overlay.visible && this.screens.length) {
      const nowScreen = isScreen(this.active);
      const wasScreen = isScreen(this.prev);
      let alpha: number;
      if (this.prev === undefined) alpha = nowScreen ? 1 : 0;
      else if (nowScreen) alpha = wasScreen ? 1 : t;
      else alpha = wasScreen ? 1 - t : 0;
      if (alpha > 0) {
        ctx.globalAlpha = alpha;
        this.drawBubble(ctx, cv);
        ctx.globalAlpha = 1;
      }
    }

    const d = this.opts.decorations;
    if (this.active !== BRB_SCENE) {
      this.drawStrokes(ctx);
      this.drawPointer(ctx);
      if (d.title.enabled && d.title.text.trim()) this.drawTitle(ctx);
    }
    if (d.logo.enabled && this.logoImg) this.drawLogo(ctx, this.logoImg);
  };

  private drawPrivacy(ctx: CanvasRenderingContext2D) {
    const W = this.width;
    const H = this.height;
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#1c2232");
    g.addColorStop(1, "#0b0d12");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const text = this.opts.decorations.brbText.trim() || "Be right back";
    let size = H * 0.075;
    ctx.font = `700 ${size}px ${FONT}`;
    const tw = ctx.measureText(text).width;
    if (tw > W * 0.85) {
      size *= (W * 0.85) / tw;
      ctx.font = `700 ${size}px ${FONT}`;
    }
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, W / 2, H / 2);
    ctx.fillStyle = BRAND;
    const bar = Math.min(W * 0.12, ctx.measureText(text).width);
    ctx.fillRect((W - bar) / 2, H / 2 + size * 0.75, bar, Math.max(3, H * 0.006));
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";
  }

  private drawStrokes(ctx: CanvasRenderingContext2D) {
    if (!this.strokes.length) return;
    const W = this.width;
    const H = this.height;
    const now = performance.now();
    if (this.autoFade) {
      this.strokes = this.strokes.filter((st) => !st.doneAt || now - st.doneAt < STROKE_LIFE_MS + STROKE_FADE_OUT_MS);
    }
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const st of this.strokes) {
      let alpha = st.tool === "highlighter" ? 0.38 : 1;
      if (this.autoFade && st.doneAt) {
        const age = now - st.doneAt;
        if (age > STROKE_LIFE_MS) alpha *= Math.max(0, 1 - (age - STROKE_LIFE_MS) / STROKE_FADE_OUT_MS);
      }
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = st.color;
      ctx.lineWidth = st.tool === "highlighter" ? H * 0.032 : Math.max(3, H * 0.0065);
      const p = st.points;
      ctx.beginPath();
      ctx.moveTo(p[0] * W, p[1] * H);
      if (p.length === 2) ctx.lineTo(p[0] * W + 0.1, p[1] * H); // a dot
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * W, p[i + 1] * H);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPointer(ctx: CanvasRenderingContext2D) {
    const W = this.width;
    const H = this.height;
    const now = performance.now();
    const p = this.pointer;
    const last = p?.trail[p.trail.length - 1];
    ctx.save();
    if (p && last && p.tool === "spotlight") {
      // dim everything except a soft circle around the pointer
      const r = H * 0.14;
      const cx = last.x * W;
      const cy = last.y * H;
      const g = ctx.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 1.15);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(0,0,0,0.62)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    } else if (p && last && p.tool === "laser") {
      const trail = p.trail.filter((q) => now - q.at < LASER_TRAIL_MS);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = p.color;
      for (let i = 1; i < trail.length; i++) {
        const a = 1 - (now - trail[i].at) / LASER_TRAIL_MS;
        ctx.globalAlpha = Math.max(0, a) * 0.6;
        ctx.lineWidth = Math.max(2, H * 0.008) * a;
        ctx.beginPath();
        ctx.moveTo(trail[i - 1].x * W, trail[i - 1].y * H);
        ctx.lineTo(trail[i].x * W, trail[i].y * H);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      const r = Math.max(5, H * 0.011);
      ctx.shadowColor = p.color;
      ctx.shadowBlur = r * 2.5;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(last.x * W, last.y * H, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.beginPath();
      ctx.arc(last.x * W, last.y * H, r * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    this.ripples = this.ripples.filter((rp) => now - rp.at < RIPPLE_MS);
    for (const rp of this.ripples) {
      const t = (now - rp.at) / RIPPLE_MS;
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = rp.color;
      ctx.lineWidth = Math.max(2, H * 0.005);
      ctx.beginPath();
      ctx.arc(rp.x * W, rp.y * H, H * (0.015 + 0.05 * t), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawTitle(ctx: CanvasRenderingContext2D) {
    const W = this.width;
    const H = this.height;
    const t = this.opts.decorations.title;
    const titleSize = Math.round(H * 0.042);
    const subSize = Math.round(H * 0.028);
    const pad = Math.round(H * 0.022);
    const accent = Math.max(4, Math.round(H * 0.008));
    const sub = t.subtitle.trim();
    ctx.save();
    ctx.textBaseline = "top";
    ctx.font = `700 ${titleSize}px ${FONT}`;
    const tw = ctx.measureText(t.text).width;
    ctx.font = `400 ${subSize}px ${FONT}`;
    const sw = sub ? ctx.measureText(sub).width : 0;
    const boxW = Math.min(W * 0.9, Math.max(tw, sw) + pad * 2 + accent);
    const boxH = pad * 2 + titleSize * 1.25 + (sub ? subSize * 1.35 : 0);
    const x = t.position === "bottom-center" ? (W - boxW) / 2 : W * 0.03;
    const y = t.position === "top-left" ? H * 0.05 : H - H * 0.06 - boxH;
    ctx.fillStyle = "rgba(10, 12, 18, 0.82)";
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, H * 0.01);
    ctx.fill();
    ctx.fillStyle = BRAND;
    ctx.fillRect(x, y, accent, boxH);
    const maxText = boxW - pad * 2 - accent;
    ctx.fillStyle = "#fff";
    ctx.font = `700 ${titleSize}px ${FONT}`;
    ctx.fillText(t.text, x + accent + pad, y + pad, maxText);
    if (sub) {
      ctx.fillStyle = "#c9ced8";
      ctx.font = `400 ${subSize}px ${FONT}`;
      ctx.fillText(sub, x + accent + pad, y + pad + titleSize * 1.25, maxText);
    }
    ctx.restore();
  }

  private drawLogo(ctx: CanvasRenderingContext2D, img: HTMLImageElement) {
    const W = this.width;
    const H = this.height;
    const l = this.opts.decorations.logo;
    const w = W * l.size;
    const h = (w * img.naturalHeight) / (img.naturalWidth || 1);
    const m = W * 0.025;
    const x = l.corner.endsWith("left") ? m : W - m - w;
    const y = l.corner.startsWith("top") ? m : H - m - h;
    ctx.globalAlpha = l.opacity;
    ctx.drawImage(img, x, y, w, h);
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ recording

  start() {
    if (!this.output) throw new Error("Call prepare() first");
    const base = RESOLUTIONS[this.opts.resolution].bitrate;
    const videoBitsPerSecond = Math.round(base * (this.opts.fps > 30 ? 1.5 : 1));
    const rec = new MediaRecorder(this.output, {
      mimeType: this.opts.mimeType || undefined,
      videoBitsPerSecond,
      audioBitsPerSecond: 128_000,
    });
    this.recorder = rec;
    this.chunks = [];
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.stopped = new Promise<Blob>((resolve) => {
      rec.onstop = () =>
        resolve(new Blob(this.chunks, { type: rec.mimeType || this.opts.mimeType || "video/webm" }));
    });
    rec.start(1000);
    this.startedAt = performance.now();
    this.pausedTotal = 0;
    this.pausedAt = 0;
  }

  pause() {
    if (this.recorder?.state === "recording") {
      this.recorder.pause();
      this.pausedAt = performance.now();
    }
  }

  resume() {
    if (this.recorder?.state === "paused") {
      this.recorder.resume();
      this.pausedTotal += performance.now() - this.pausedAt;
      this.pausedAt = 0;
    }
  }

  /** Elapsed recording time in milliseconds, excluding pauses. */
  elapsedMs(): number {
    if (!this.startedAt) return 0;
    const now = this.pausedAt || performance.now();
    return Math.max(0, now - this.startedAt - this.pausedTotal);
  }

  stop(): Promise<RecordingResult> {
    if (this.finishing) return this.finishing;
    this.finishing = (async () => {
      const durationSec = this.elapsedMs() / 1000;
      const rec = this.recorder;
      if (!rec || !this.stopped) {
        this.cleanup();
        throw new Error("Recording was not started");
      }
      if (rec.state !== "inactive") rec.stop();
      const blob = await this.stopped;
      this.cleanup();
      return {
        blob,
        durationSec,
        width: this.width,
        height: this.height,
        mimeType: blob.type,
      };
    })();
    return this.finishing;
  }

  /** Abort without producing a file (e.g. cancelled during the countdown). */
  cancel() {
    if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop();
    this.cleanup();
  }

  private cleanup() {
    if (this.cleanedUp) return;
    this.cleanedUp = true;
    this.stopTicker?.();
    this.output?.getTracks().forEach((t) => t.stop());
    this.sources.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    this.screens.forEach((s) => this.disposeScreen(s));
    this.audioCtx?.close().catch(() => {});
    if (this.camVideo) this.camVideo.srcObject = null;
    this.ctx2d = undefined;
  }
}

/** Human-friendly message for getUserMedia / getDisplayMedia errors. */
export function describeMediaError(err: unknown): string {
  if (err instanceof DOMException) {
    switch (err.name) {
      case "NotAllowedError":
        return "Permission was denied or the screen picker was cancelled.";
      case "NotFoundError":
        return "No matching camera or microphone was found.";
      case "NotReadableError":
        return "The camera or microphone is already in use by another application.";
      case "OverconstrainedError":
        return "The selected device does not support the requested settings.";
      case "NotSupportedError":
        return "This browser does not support the requested recording settings.";
    }
    return err.message || err.name;
  }
  return err instanceof Error ? err.message : String(err);
}
