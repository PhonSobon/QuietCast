"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatDuration } from "@/lib/format";
import { useT } from "@/lib/i18n";
import {
  MinusIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RedoIcon,
  RefreshIcon,
  ScissorsIcon,
  SplitIcon,
  TrashIcon,
  UndoIcon,
} from "./icons";

/** One piece of the original video, between two cuts. Removed pieces are left out of the result. */
interface Piece {
  start: number;
  end: number;
  removed: boolean;
}

export interface Segment {
  start: number;
  end: number;
}

/** Shortest piece a split may leave behind, in seconds. */
const MIN_PIECE = 0.1;
const ZOOMS = [1, 2, 4, 8, 16];

const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);

/** "1:02.3": minutes, seconds and tenths, for the timeline readout. */
function fmtPrecise(sec: number) {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rest = (s - m * 60).toFixed(1).padStart(4, "0");
  return `${m}:${rest}`;
}

/** The kept parts, with neighbouring kept pieces joined into one segment. */
export function keptSegments(pieces: Piece[]): Segment[] {
  const out: Segment[] = [];
  for (const p of pieces) {
    if (p.removed) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last.end - p.start) < 1e-6) last.end = p.end;
    else out.push({ start: p.start, end: p.end });
  }
  return out;
}

/**
 * Cut editor in the style of CapCut / TikTok: a timeline with frame thumbnails and a playhead.
 * Split at the playhead, select a piece and delete it (or delete everything left / right of the
 * playhead), drag a cut to move it, undo / redo. Playback skips removed pieces, so what you play
 * is what you will get. Saving makes a new MP4; the original is kept.
 */
export default function CutEditor({
  filmstrip,
  duration: known,
  videoRef,
  busy,
  onCancel,
  onSave,
}: {
  /** Image with frames across the whole video for the timeline (URL), or null for a plain track */
  filmstrip: string | null;
  duration: number;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  busy: boolean;
  onCancel: () => void;
  onSave: (segments: Segment[]) => void;
}) {
  const t = useT();
  const playerDuration = useCallback(() => {
    const d = videoRef.current?.duration;
    return d && Number.isFinite(d) ? d : 0;
  }, [videoRef]);
  const [duration, setDuration] = useState(() => known || playerDuration());

  // edit history: pieces[] snapshots
  const [history, setHistory] = useState<Piece[][]>(() => [[{ start: 0, end: duration, removed: false }]]);
  const [step, setStep] = useState(0);
  const pieces = history[step];
  const [selected, setSelected] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [stripOk, setStripOk] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const piecesRef = useRef(pieces);
  piecesRef.current = pieces;

  // the player may learn the real duration after the editor opens
  useEffect(() => {
    if (duration) return;
    const id = setInterval(() => {
      const d = playerDuration();
      if (d) {
        setDuration(d);
        setHistory([[{ start: 0, end: d, removed: false }]]);
        setStep(0);
      }
    }, 500);
    return () => clearInterval(id);
  }, [duration, playerDuration]);

  const commit = useCallback(
    (next: Piece[]) => {
      setHistory((h) => [...h.slice(0, step + 1), next].slice(-100));
      setStep((s) => Math.min(s + 1, 99));
    },
    [step],
  );
  const canUndo = step > 0;
  const canRedo = step < history.length - 1;
  const undo = useCallback(() => canUndo && setStep((s) => s - 1), [canUndo]);
  const redo = useCallback(() => canRedo && setStep((s) => s + 1), [canRedo]);

  // keep the selection valid after undo / redo
  useEffect(() => {
    if (selected !== null && selected >= pieces.length) setSelected(null);
  }, [pieces, selected]);

  const pieceAt = useCallback(
    (time: number) => {
      const i = pieces.findIndex((p) => time >= p.start && time < p.end);
      return i === -1 ? pieces.length - 1 : i;
    },
    [pieces],
  );

  const seek = useCallback(
    (time: number) => {
      const v = videoRef.current;
      const x = clamp(time, 0, duration);
      if (v) v.currentTime = x;
      setNow(x);
    },
    [videoRef, duration],
  );

  // ---- playhead + skip removed parts while playing
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      const time = v.currentTime;
      if (!v.paused) {
        const ps = piecesRef.current;
        const here = ps.find((p) => time >= p.start && time < p.end);
        if (here?.removed) {
          const next = ps.find((p) => !p.removed && p.start >= here.end - 1e-6);
          if (next) v.currentTime = next.start;
          else {
            v.pause();
            v.currentTime = here.start;
          }
        }
      }
      setNow(v.currentTime);
      setPlaying(!v.paused);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [videoRef]);

  // ---- edit operations
  const split = useCallback(() => {
    const i = pieces.findIndex((p) => now - p.start >= MIN_PIECE && p.end - now >= MIN_PIECE);
    if (i === -1) return;
    const p = pieces[i];
    commit([...pieces.slice(0, i), { ...p, end: now }, { ...p, start: now }, ...pieces.slice(i + 1)]);
    setSelected(i + 1);
  }, [pieces, now, commit]);

  const toggleRemoved = useCallback(
    (i: number | null) => {
      if (i === null || !pieces[i]) return;
      const next = pieces.map((p, j) => (j === i ? { ...p, removed: !p.removed } : p));
      if (next.every((p) => p.removed)) return; // something must stay
      commit(next);
    },
    [pieces, commit],
  );

  /** Remove everything on one side of the playhead (CapCut's "Delete left" / "Delete right"). */
  const deleteSide = useCallback(
    (side: "left" | "right") => {
      let next = pieces;
      const i = pieces.findIndex((p) => now - p.start >= MIN_PIECE && p.end - now >= MIN_PIECE);
      if (i !== -1) {
        const p = pieces[i];
        next = [...pieces.slice(0, i), { ...p, end: now }, { ...p, start: now }, ...pieces.slice(i + 1)];
      }
      next = next.map((p) =>
        (side === "left" ? p.end <= now + 1e-6 : p.start >= now - 1e-6) ? { ...p, removed: true } : p,
      );
      if (next.every((p) => p.removed)) return;
      commit(next);
      setSelected(null);
    },
    [pieces, now, commit],
  );

  const reset = () => {
    commit([{ start: 0, end: duration, removed: false }]);
    setSelected(null);
  };

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  }, [videoRef]);

  const segments = useMemo(() => keptSegments(pieces), [pieces]);
  const kept = segments.reduce((sum, s) => sum + (s.end - s.start), 0);
  const changed = !(segments.length === 1 && segments[0].start === 0 && segments[0].end >= duration - 1e-6);
  const valid = duration > 0 && kept >= 0.5 && changed;

  const preview = () => {
    const v = videoRef.current;
    if (!v || !segments.length) return;
    v.currentTime = segments[0].start;
    void v.play().catch(() => {});
  };

  // ---- keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      let handled = true;
      if (mod && key === "z" && !e.shiftKey) undo();
      else if (mod && (key === "y" || (key === "z" && e.shiftKey))) redo();
      else if ((mod && key === "b") || (!mod && key === "s")) split();
      else if (!mod && (key === "delete" || key === "backspace")) toggleRemoved(selected ?? pieceAt(now));
      else if (!mod && key === "q") deleteSide("left");
      else if (!mod && key === "w") deleteSide("right");
      else if (!mod && key === " " && el?.tagName !== "BUTTON") togglePlay();
      else if (!mod && key === "arrowleft") seek(now - (e.shiftKey ? 1 : 1 / 30));
      else if (!mod && key === "arrowright") seek(now + (e.shiftKey ? 1 : 1 / 30));
      else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [undo, redo, split, toggleRemoved, deleteSide, togglePlay, seek, selected, pieceAt, now]);

  // ---- timeline pointer handling: scrub, select, drag a cut
  const timeFromX = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || !duration) return 0;
    return clamp(((clientX - r.left) / r.width) * duration, 0, duration);
  };

  const onTrackDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const time = timeFromX(e.clientX);
    seek(time);
    setSelected(pieceAt(time));
    const move = (ev: PointerEvent) => seek(timeFromX(ev.clientX));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Drag the cut between piece i and i + 1. One undo step for the whole drag. */
  const onCutDown = (i: number) => (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const base = pieces;
    let latest = base;
    const lo = base[i].start + MIN_PIECE;
    const hi = base[i + 1].end - MIN_PIECE;
    const move = (ev: PointerEvent) => {
      const x = clamp(timeFromX(ev.clientX), lo, hi);
      latest = base.map((p, j) => (j === i ? { ...p, end: x } : j === i + 1 ? { ...p, start: x } : p));
      setHistory((h) => [...h.slice(0, step + 1), latest]);
      setStep(step + 1);
      seek(x);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // keep the playhead in view while zoomed in
  useEffect(() => {
    const sc = scroller.current;
    if (!sc || zoom === 1 || !duration) return;
    const x = (now / duration) * sc.scrollWidth;
    if (x < sc.scrollLeft + 24 || x > sc.scrollLeft + sc.clientWidth - 24) sc.scrollLeft = x - sc.clientWidth / 2;
  }, [now, zoom, duration]);

  const pct = (x: number) => (duration ? `${(clamp(x, 0, duration) / duration) * 100}%` : "0%");
  const selPiece = selected !== null ? pieces[selected] : null;
  const canSplit = pieces.some((p) => now - p.start >= MIN_PIECE && p.end - now >= MIN_PIECE);

  // tick marks: about 8 labels across the visible width
  const ticks = useMemo(() => {
    if (!duration) return [];
    const target = duration / (8 * zoom);
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => s >= target) ?? 1200;
    const out: number[] = [];
    for (let x = 0; x <= duration + 1e-6; x += step) out.push(x);
    return out;
  }, [duration, zoom]);

  const tool = (label: string, icon: React.ReactNode, onClick: () => void, disabled = false, hint?: string) => (
    <button
      type="button"
      className="btn btn-ghost flex-col gap-0.5 px-2.5 py-1.5 text-[11px] leading-tight"
      onClick={onClick}
      disabled={disabled}
      title={hint ? `${label} (${hint})` : label}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <section className="space-y-3 rounded-xl border border-line bg-white/[0.03] p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-semibold">
          <ScissorsIcon /> {t("cut.title")}
        </h3>
        <span className="text-xs text-muted">
          {t("cut.result", { a: formatDuration(kept), b: formatDuration(duration) })}
        </span>
      </div>

      {/* transport */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="btn btn-secondary h-9 w-9 justify-center p-0"
          onClick={togglePlay}
          aria-label={playing ? t("cut.pause") : t("cut.play")}
          title={`${playing ? t("cut.pause") : t("cut.play")} (Space)`}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <span className="font-mono text-xs tabular-nums text-gray-200">
          {fmtPrecise(now)} <span className="text-muted">/ {fmtPrecise(duration)}</span>
        </span>
        <div className="ml-auto flex items-center gap-1" aria-label={t("cut.zoom")}>
          <button
            type="button"
            className="btn btn-ghost h-7 w-7 justify-center p-0"
            onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])}
            disabled={zoom === ZOOMS[0]}
            aria-label={t("cut.zoomOut")}
            title={t("cut.zoomOut")}
          >
            <MinusIcon />
          </button>
          <span className="w-8 text-center font-mono text-xs text-muted">{zoom}×</span>
          <button
            type="button"
            className="btn btn-ghost h-7 w-7 justify-center p-0"
            onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)])}
            disabled={zoom === ZOOMS[ZOOMS.length - 1]}
            aria-label={t("cut.zoomIn")}
            title={t("cut.zoomIn")}
          >
            <PlusIcon />
          </button>
        </div>
      </div>

      {/* timeline */}
      <div ref={scroller} className="overflow-x-auto pb-1">
        <div style={{ width: `${zoom * 100}%` }} className="relative select-none">
          {/* ruler */}
          <div className="relative h-4 text-[10px] text-muted" aria-hidden="true">
            {ticks.map((x) => (
              <span
                key={x}
                className={`absolute font-mono ${
                  x === 0 ? "" : x > duration - duration / (16 * zoom) ? "-translate-x-full" : "-translate-x-1/2"
                }`}
                style={{ left: pct(x) }}
              >
                {formatDuration(x)}
              </span>
            ))}
          </div>
          <div
            ref={track}
            className="relative h-16 cursor-pointer touch-none overflow-hidden rounded-lg bg-black/60"
            onPointerDown={onTrackDown}
            role="slider"
            tabIndex={0}
            aria-label={t("cut.timeline")}
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(now)}
            aria-valuetext={fmtPrecise(now)}
          >
            {stripOk && filmstrip && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={filmstrip}
                alt=""
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full object-fill opacity-90"
                onError={() => setStripOk(false)}
              />
            )}
            {pieces.map((p, i) => (
              <div
                key={`${i}-${p.start}`}
                className={`absolute inset-y-0 border-y-2 ${
                  p.removed
                    ? "cut-removed border-transparent"
                    : selected === i
                      ? "border-white"
                      : "border-transparent"
                } ${selected === i ? "z-10 ring-2 ring-inset ring-white" : ""}`}
                style={{ left: pct(p.start), width: pct(p.end - p.start) }}
              >
                {p.removed && (
                  <span className="absolute inset-0 grid place-items-center text-[10px] font-medium uppercase tracking-wide text-white/80">
                    {p.end - p.start > duration / (12 * zoom) ? t("cut.removed") : ""}
                  </span>
                )}
              </div>
            ))}
            {/* cuts: drag to move */}
            {pieces.slice(0, -1).map((p, i) => (
              <div
                key={`cut-${i}`}
                className="group absolute inset-y-0 z-20 w-3 -translate-x-1/2 cursor-ew-resize"
                style={{ left: pct(p.end) }}
                onPointerDown={onCutDown(i)}
                title={t("cut.dragCut")}
              >
                <div className="mx-auto h-full w-1 rounded bg-white/90 shadow group-hover:bg-brand" />
              </div>
            ))}
            {/* playhead */}
            <div
              className="pointer-events-none absolute inset-y-0 z-30 w-0.5 -translate-x-1/2 bg-brand shadow-[0_0_0_1px_rgba(0,0,0,.4)]"
              style={{ left: pct(now) }}
            >
              <div className="absolute -top-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-brand" />
            </div>
          </div>
        </div>
      </div>

      {/* tools */}
      <div className="flex flex-wrap items-center gap-1 border-y border-line py-1.5">
        {tool(t("cut.split"), <SplitIcon />, split, !canSplit, "S")}
        {tool(
          selPiece?.removed ? t("cut.restore") : t("cut.delete"),
          selPiece?.removed ? <RefreshIcon /> : <TrashIcon />,
          () => toggleRemoved(selected),
          selected === null,
          "Del",
        )}
        {tool(t("cut.deleteLeft"), <span className="font-mono text-xs leading-4">⇤</span>, () => deleteSide("left"), now <= MIN_PIECE, "Q")}
        {tool(
          t("cut.deleteRight"),
          <span className="font-mono text-xs leading-4">⇥</span>,
          () => deleteSide("right"),
          now >= duration - MIN_PIECE,
          "W",
        )}
        <span className="mx-1 h-8 w-px bg-line" aria-hidden="true" />
        {tool(t("cut.undo"), <UndoIcon />, undo, !canUndo, "Ctrl+Z")}
        {tool(t("cut.redo"), <RedoIcon />, redo, !canRedo, "Ctrl+Shift+Z")}
        {tool(t("cut.reset"), <RefreshIcon />, reset, !changed && pieces.length === 1)}
      </div>

      <p className="text-xs text-muted">{t("cut.help")}</p>
      {duration > 0 && kept < 0.5 && <p className="text-xs text-amber-300">{t("cut.tooShort")}</p>}

      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary py-1.5" disabled={!valid || busy} onClick={() => onSave(segments)}>
          {t("cut.save")}
        </button>
        <button className="btn btn-secondary py-1.5" disabled={!segments.length} onClick={preview}>
          <PlayIcon /> {t("cut.preview")}
        </button>
        <button className="btn btn-ghost py-1.5" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>
    </section>
  );
}
