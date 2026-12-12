export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/$/, "");

export type RecordingMode = "screen" | "camera" | "screen_camera";

export type JobStatus = "none" | "processing" | "done" | "failed";

export interface Health {
  status: string;
  ffmpeg: boolean;
  transcriber: { available: boolean; languages: string[] | null; error: string | null };
}

export interface Recording {
  id: string;
  title: string;
  mime_type: string;
  size_bytes: number;
  duration_sec: number;
  mode: RecordingMode;
  width: number | null;
  height: number | null;
  has_thumbnail: boolean;
  has_mp4: boolean;
  convert_status: JobStatus;
  has_transcript: boolean;
  transcript_status: JobStatus;
  transcript_error: string | null;
  /** "" = not in a folder */
  folder: string;
  tags: string[];
  created_at: string;
}

export type SortOrder = "newest" | "oldest" | "longest" | "largest" | "title";

export interface LibraryIndex {
  total: number;
  unfiled: number;
  folders: { name: string; count: number }[];
  tags: { name: string; count: number }[];
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, init);
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* ignore */
    }
    throw new Error(detail || `Request failed (${res.status})`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export function health() {
  return request<Health>("/api/health");
}

export function listRecordings(opts: { q?: string; folder?: string | null; tag?: string | null; sort?: SortOrder } = {}) {
  const p = new URLSearchParams();
  if (opts.q) p.set("q", opts.q);
  // folder "" = only recordings that are not in a folder; null/undefined = all
  if (opts.folder !== null && opts.folder !== undefined) p.set("folder", opts.folder);
  if (opts.tag) p.set("tag", opts.tag);
  if (opts.sort && opts.sort !== "newest") p.set("sort", opts.sort);
  const qs = p.toString();
  return request<Recording[]>(`/api/recordings${qs ? `?${qs}` : ""}`);
}

export function libraryIndex() {
  return request<LibraryIndex>("/api/library");
}

export function getRecording(id: string) {
  return request<Recording>(`/api/recordings/${id}`);
}

/** Change the title, folder and/or tags; fields that are left out stay as they are. */
export function updateRecording(id: string, patch: { title?: string; folder?: string; tags?: string[] }) {
  return request<Recording>(`/api/recordings/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
}

export function deleteRecording(id: string) {
  return request<void>(`/api/recordings/${id}`, { method: "DELETE" });
}

export function convertRecording(id: string) {
  return request<Recording>(`/api/recordings/${id}/convert`, { method: "POST" });
}

/** Save [start, end] seconds as a NEW recording (share-ready MP4). The original is kept. */
export function trimRecording(id: string, start: number, end: number) {
  return request<Recording>(`/api/recordings/${id}/trim`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ start, end }),
  });
}

/** Keep only `segments` (in order) and join them into a NEW recording (share-ready MP4). The original is kept. */
export function cutRecording(id: string, segments: { start: number; end: number }[]) {
  return request<Recording>(`/api/recordings/${id}/cut`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ segments }),
  });
}

/** Speech to text (Khmer / English) with Sota ASR; makes subtitles (server-side, async). */
export function transcribeRecording(id: string) {
  return request<Recording>(`/api/recordings/${id}/transcribe`, { method: "POST" });
}

export interface Caption {
  start: number;
  end: number;
  text: string;
}

export interface Transcript {
  text: string;
  seconds: number;
  captions: Caption[];
}

export function getTranscript(id: string) {
  return request<Transcript>(`/api/recordings/${id}/transcript`);
}

export function captionsUrl(id: string, format: "vtt" | "srt" | "txt" = "vtt", download = false, version = "") {
  const p = new URLSearchParams({ format });
  if (download) p.set("download", "true");
  if (version) p.set("v", version);
  return `${API_URL}/api/recordings/${id}/captions?${p}`;
}

export function fileUrl(id: string, opts: { format?: "original" | "mp4"; download?: boolean } = {}) {
  const p = new URLSearchParams();
  if (opts.format) p.set("format", opts.format);
  if (opts.download) p.set("download", "true");
  const qs = p.toString();
  return `${API_URL}/api/recordings/${id}/file${qs ? `?${qs}` : ""}`;
}

export function thumbnailUrl(id: string) {
  return `${API_URL}/api/recordings/${id}/thumbnail`;
}

/** A row of small frames across the whole video, for the cut editor's timeline. */
export function filmstripUrl(id: string) {
  return `${API_URL}/api/recordings/${id}/filmstrip`;
}

/** The page where anyone who can reach this app can watch a recording. */
export function watchUrl(id: string) {
  return `${window.location.origin}/watch/${id}`;
}

export interface UploadMeta {
  title: string;
  durationSec: number;
  mode: RecordingMode;
  width?: number;
  height?: number;
  /** Make subtitles (speech to text) after upload */
  transcribe?: boolean;
  folder?: string;
  tags?: string[];
}

/** Upload with progress reporting (fetch has no upload progress, so use XHR). */
export function uploadRecording(
  blob: Blob,
  meta: UploadMeta,
  onProgress?: (fraction: number) => void,
): { promise: Promise<Recording>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<Recording>((resolve, reject) => {
    const form = new FormData();
    const ext = blob.type.includes("mp4") ? "mp4" : "webm";
    form.append("file", blob, `recording.${ext}`);
    form.append("title", meta.title);
    form.append("duration_sec", String(meta.durationSec));
    form.append("mode", meta.mode);
    if (meta.width) form.append("width", String(meta.width));
    if (meta.height) form.append("height", String(meta.height));
    if (meta.transcribe) form.append("transcribe", "true");
    if (meta.folder) form.append("folder", meta.folder);
    if (meta.tags?.length) form.append("tags", meta.tags.join(","));

    xhr.open("POST", `${API_URL}/api/recordings`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(JSON.parse(xhr.responseText));
      } else {
        let detail = `Upload failed (${xhr.status})`;
        try {
          detail = JSON.parse(xhr.responseText).detail ?? detail;
        } catch {
          /* ignore */
        }
        reject(new Error(detail));
      }
    };
    xhr.onerror = () => reject(new Error("Cannot reach the server. Is the backend running?"));
    xhr.onabort = () => reject(new Error("Upload cancelled"));
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}
