"use client";

import { useCallback, useEffect, useState } from "react";
import { type Decorations, DEFAULT_DECORATIONS, type DisplaySurface, type Mode, type OverlayOptions, type Resolution } from "./recorder";

export interface Settings {
  mode: Mode;
  resolution: Resolution;
  fps: 30 | 60;
  displaySurface: DisplaySurface;
  mic: boolean;
  micDeviceId: string;
  noiseSuppression: boolean;
  systemAudio: boolean;
  cameraDeviceId: string;
  format: "webm" | "mp4";
  overlay: OverlayOptions;
  /** Title banner, logo and privacy-screen text drawn on the video */
  decorations: Decorations;
  countdown: 0 | 3 | 5 | 10;
  autoStopMin: number;
  autoUpload: boolean;
  /** AI noise removal with NVIDIA RE-USE (applied on the server after saving) */
  aiDenoise: boolean;
  /** Speech to text / subtitles with Sota ASR (Khmer + English), made on the server after saving */
  autoTranscribe: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  mode: "screen_camera",
  resolution: "1080p",
  fps: 30,
  displaySurface: "any",
  mic: true,
  micDeviceId: "",
  noiseSuppression: true,
  systemAudio: true,
  cameraDeviceId: "",
  // MP4 plays in Telegram / on phones; falls back to WebM where the browser can't record MP4
  format: "mp4",
  overlay: { visible: true, x: 0.86, y: 0.8, size: "medium", shape: "circle", mirror: true },
  decorations: DEFAULT_DECORATIONS,
  countdown: 3,
  autoStopMin: 0,
  autoUpload: false,
  aiDenoise: false,
  autoTranscribe: false,
};

const KEY = "recorder.settings.v2";
/** v1 defaulted to WebM; its saved format is dropped so the MP4 default applies. */
const OLD_KEY = "recorder.settings.v1";

/** Settings persisted in localStorage (best effort; works without it). */
export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);

  useEffect(() => {
    try {
      const current = localStorage.getItem(KEY);
      const raw = current ?? localStorage.getItem(OLD_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (!current) delete saved.format;
        const overlay = { ...DEFAULT_SETTINGS.overlay, ...(saved.overlay ?? {}) };
        // older versions stored a fixed corner instead of a free position
        const corner = saved.overlay?.position as string | undefined;
        if (corner && typeof saved.overlay?.x !== "number") {
          overlay.x = corner.endsWith("left") ? 0.14 : 0.86;
          overlay.y = corner.startsWith("top") ? 0.2 : 0.8;
        }
        delete (overlay as { position?: string }).position;
        const d = saved.decorations ?? {};
        const decorations: Decorations = {
          ...DEFAULT_DECORATIONS,
          ...d,
          title: { ...DEFAULT_DECORATIONS.title, ...(d.title ?? {}) },
          logo: { ...DEFAULT_DECORATIONS.logo, ...(d.logo ?? {}) },
        };
        setSettings({ ...DEFAULT_SETTINGS, ...saved, overlay, decorations });
      }
    } catch {
      /* storage unavailable */
    }
  }, []);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  }, []);

  const updateOverlay = useCallback(
    (patch: Partial<OverlayOptions>) =>
      setSettings((prev) => {
        const next = { ...prev, overlay: { ...prev.overlay, ...patch } };
        try {
          localStorage.setItem(KEY, JSON.stringify(next));
        } catch {
          /* storage unavailable */
        }
        return next;
      }),
    [],
  );

  const updateDecorations = useCallback(
    (patch: { title?: Partial<Decorations["title"]>; logo?: Partial<Decorations["logo"]>; brbText?: string }) =>
      setSettings((prev) => {
        const d = prev.decorations;
        const next = {
          ...prev,
          decorations: {
            brbText: patch.brbText ?? d.brbText,
            title: { ...d.title, ...patch.title },
            logo: { ...d.logo, ...patch.logo },
          },
        };
        try {
          localStorage.setItem(KEY, JSON.stringify(next));
        } catch {
          /* storage unavailable (e.g. a very large logo) */
        }
        return next;
      }),
    [],
  );

  return { settings, update, updateOverlay, updateDecorations };
}
