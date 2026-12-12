/** Grab still frames from a video in the browser: thumbnails and the cut editor's filmstrip. */

function once(el: EventTarget, event: string, ms = 8000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      el.removeEventListener(event, done);
      reject(new Error(`timeout waiting for ${event}`));
    }, ms);
    const done = () => {
      clearTimeout(timer);
      el.removeEventListener(event, done);
      resolve();
    };
    el.addEventListener(event, done);
  });
}

/** A hidden, loaded video for `src`, with a usable duration (browser WebM files have none in the header). */
async function loadVideo(src: string): Promise<HTMLVideoElement> {
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = src;
  await once(v, "loadeddata");
  if (!Number.isFinite(v.duration)) {
    v.currentTime = 1e101; // forces the browser to find the real duration
    await once(v, "durationchange").catch(() => {});
    v.currentTime = 0;
    await once(v, "seeked").catch(() => {});
  }
  return v;
}

async function seekTo(v: HTMLVideoElement, t: number) {
  if (Math.abs(v.currentTime - t) < 0.01) return;
  const seeked = once(v, "seeked");
  v.currentTime = t;
  await seeked;
}

/**
 * One image with `count` small frames side by side, spread across the video (a data: URL),
 * or null if the browser can't decode it.
 */
export async function makeFilmstrip(src: string, durationSec: number, count = 12, height = 72): Promise<string | null> {
  try {
    const v = await loadVideo(src);
    const duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : durationSec;
    if (!duration || !v.videoWidth) return null;
    const w = Math.round((v.videoWidth / v.videoHeight) * height);
    const canvas = document.createElement("canvas");
    canvas.width = w * count;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    for (let i = 0; i < count; i++) {
      await seekTo(v, Math.min(duration - 0.05, ((i + 0.5) / count) * duration));
      ctx.drawImage(v, i * w, 0, w, height);
    }
    v.removeAttribute("src");
    v.load();
    return canvas.toDataURL("image/jpeg", 0.7);
  } catch {
    return null;
  }
}

/** A small JPEG of a frame about 1 s in (or the first frame of a short video). */
export async function makeThumbnail(blob: Blob, width = 480): Promise<Blob | null> {
  const url = URL.createObjectURL(blob);
  try {
    const v = await loadVideo(url);
    if (!v.videoWidth) return null;
    await seekTo(v, Math.min(1, (Number.isFinite(v.duration) ? v.duration : 1) / 2));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = Math.round((v.videoHeight / v.videoWidth) * width);
    canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.75));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
