/**
 * ffmpeg in the browser (ffmpeg.wasm), for cutting and MP4 conversion without a server.
 *
 * The files (~32 MB, cached by the browser after the first use) come from the jsDelivr CDN only
 * when they are first needed. They are loaded at runtime instead of through the bundler: the worker
 * script must be same-origin, so it is wrapped in a blob: URL; the core and the .wasm it loads may
 * come from the CDN. The worker protocol is the one of @ffmpeg/ffmpeg 0.12.
 * Videos never leave the computer.
 */

const FFMPEG_VERSION = "0.12.15";
const CORE_VERSION = "0.12.10";
const CDN = "https://cdn.jsdelivr.net/npm";
const WORKER_URL = `${CDN}/@ffmpeg/ffmpeg@${FFMPEG_VERSION}/dist/umd/814.ffmpeg.js`;
const CORE_URL = `${CDN}/@ffmpeg/core@${CORE_VERSION}/dist/umd/ffmpeg-core.js`;
const WASM_URL = `${CDN}/@ffmpeg/core@${CORE_VERSION}/dist/umd/ffmpeg-core.wasm`;

type Message = { id?: number; type: string; data: unknown };

class FFmpegWorker {
  private worker: Worker | null = null;
  private nextId = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private logListeners = new Set<(line: string) => void>();
  private loading: Promise<void> | null = null;

  load(): Promise<void> {
    if (!this.loading) {
      this.loading = (async () => {
        const res = await fetch(WORKER_URL);
        if (!res.ok) throw new Error(`Could not download the video tools (${res.status})`);
        const url = URL.createObjectURL(new Blob([await res.text()], { type: "text/javascript" }));
        const worker = new Worker(url);
        this.worker = worker;
        worker.onmessage = ({ data }: MessageEvent<Message>) => {
          if (data.type === "LOG") {
            const line = (data.data as { message?: string })?.message ?? "";
            this.logListeners.forEach((fn) => fn(line));
            return;
          }
          if (data.type === "PROGRESS" || data.id === undefined) return;
          const p = this.pending.get(data.id);
          if (!p) return;
          this.pending.delete(data.id);
          if (data.type === "ERROR") p.reject(new Error(String(data.data)));
          else p.resolve(data.data);
        };
        worker.onerror = (e) => {
          this.failAll(new Error(e.message || "The video tools stopped unexpectedly"));
        };
        await this.call("LOAD", { coreURL: CORE_URL, wasmURL: WASM_URL });
      })().catch((e) => {
        this.terminate();
        throw e;
      });
    }
    return this.loading;
  }

  private call<T = unknown>(type: string, data: unknown, transfer: Transferable[] = []): Promise<T> {
    const worker = this.worker;
    if (!worker) return Promise.reject(new Error("The video tools are not loaded"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      worker.postMessage({ id, type, data }, transfer);
    });
  }

  private failAll(err: Error) {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }

  onLog(fn: (line: string) => void) {
    this.logListeners.add(fn);
    return () => this.logListeners.delete(fn);
  }

  /** Runs ffmpeg with `args`; resolves with its exit code. */
  exec(args: string[]) {
    return this.call<number>("EXEC", { args, timeout: -1 });
  }

  writeFile(path: string, data: Uint8Array) {
    return this.call<boolean>("WRITE_FILE", { path, data }, [data.buffer]);
  }

  readFile(path: string) {
    return this.call<Uint8Array>("READ_FILE", { path, encoding: "binary" });
  }

  deleteFile(path: string) {
    return this.call<boolean>("DELETE_FILE", { path }).catch(() => false);
  }

  terminate() {
    this.failAll(new Error("cancelled"));
    this.worker?.terminate();
    this.worker = null;
    this.loading = null;
  }
}

let shared: FFmpegWorker | null = null;
const get = () => (shared ??= new FFmpegWorker());

/** Stops the running job (if any). The next job loads the tools again (from the browser cache). */
export function cancelFFmpeg() {
  shared?.terminate();
  shared = null;
}

export interface Segment {
  start: number;
  end: number;
}

export type Stage = "loading" | "working";

const ENCODE = [
  "-c:v", "libx264", "-preset", "ultrafast", "-crf", "24", "-pix_fmt", "yuv420p",
  "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
];
const EVEN = "scale=trunc(iw/2)*2:trunc(ih/2)*2";

function seconds(hms: string) {
  const [h, m, s] = hms.split(":").map(Number);
  return h * 3600 + m * 60 + s;
}

/**
 * Makes a share-ready MP4 (H.264 + AAC) from `blob`. With `segments`, only those parts are kept,
 * joined in order (like Split + Delete in a video editor). Without, the whole video is converted;
 * H.264 input is copied without re-encoding, which is fast.
 *
 * `onProgress` gets the stage and a fraction 0..1 (or null when unknown).
 */
export async function makeMp4(
  blob: Blob,
  opts: { segments?: Segment[]; durationSec: number; onProgress?: (stage: Stage, fraction: number | null) => void },
): Promise<Blob> {
  const ff = get();
  opts.onProgress?.("loading", null);
  await ff.load();
  opts.onProgress?.("working", 0);

  const input = blob.type.includes("mp4") ? "in.mp4" : "in.webm";
  await ff.writeFile(input, new Uint8Array(await blob.arrayBuffer()));

  // what is inside? (ffmpeg -i with no output prints the streams and exits with an error)
  const info: string[] = [];
  const offInfo = ff.onLog((l) => info.push(l));
  await ff.exec(["-hide_banner", "-i", input]);
  offInfo();
  const streams = info.filter((l) => l.includes("Stream #"));
  const hasAudio = streams.some((l) => l.includes("Audio:"));
  const isH264 = streams.some((l) => /Video: h264/.test(l));

  const segments = opts.segments?.length ? opts.segments : null;
  const total = segments ? segments.reduce((s, x) => s + (x.end - x.start), 0) : opts.durationSec;
  const offProgress = ff.onLog((line) => {
    const m = /time=(\d+:\d+:\d+(?:\.\d+)?)/.exec(line);
    if (m && total > 0) opts.onProgress?.("working", Math.min(1, seconds(m[1]) / total));
  });

  const out = "out.mp4";
  try {
    let code: number;
    if (!segments) {
      code = isH264
        ? await ff.exec(["-i", input, "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out])
        : 1;
      if (code !== 0) code = await ff.exec(["-i", input, "-map", "0:v:0", "-map", "0:a:0?", "-vf", EVEN, ...ENCODE, out]);
    } else if (segments.length === 1) {
      const [{ start, end }] = segments;
      code = await ff.exec([
        "-ss", start.toFixed(3), "-to", end.toFixed(3), "-i", input,
        "-map", "0:v:0", "-map", "0:a:0?", "-vf", EVEN, ...ENCODE, out,
      ]);
    } else {
      const parts: string[] = [];
      const labels: string[] = [];
      segments.forEach(({ start, end }, i) => {
        parts.push(`[0:v:0]trim=start=${start.toFixed(3)}:end=${end.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`);
        labels.push(`[v${i}]`);
        if (hasAudio) {
          parts.push(`[0:a:0]atrim=start=${start.toFixed(3)}:end=${end.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
          labels.push(`[a${i}]`);
        }
      });
      parts.push(`${labels.join("")}concat=n=${segments.length}:v=1:a=${hasAudio ? 1 : 0}[vc]${hasAudio ? "[ac]" : ""}`);
      parts.push(`[vc]${EVEN}[vout]`);
      code = await ff.exec([
        "-i", input, "-filter_complex", parts.join(";"),
        "-map", "[vout]", ...(hasAudio ? ["-map", "[ac]"] : []), ...ENCODE, out,
      ]);
    }
    if (code !== 0) throw new Error("Making the video failed. The recording may be too large for the browser.");
    const data = await ff.readFile(out);
    opts.onProgress?.("working", 1);
    return new Blob([data as BlobPart], { type: "video/mp4" });
  } finally {
    offProgress();
    await ff.deleteFile(input);
    await ff.deleteFile(out);
  }
}
