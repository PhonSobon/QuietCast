"use client";

import { useEffect, useRef } from "react";
import LiveVideo from "./LiveVideo";
import {
  CameraIcon,
  EyeOffIcon,
  HighlighterIcon,
  MicIcon,
  MonitorIcon,
  MuteIcon,
  PenIcon,
  PlusIcon,
  SpeakerIcon,
  TrashIcon,
  UndoIcon,
  XIcon,
} from "./icons";
import type { AudioLevels, PenTool, SceneInfo } from "@/lib/recorder";

// ------------------------------------------------------------------ scenes

/**
 * OBS-style scene switcher shown while recording: every shared screen / window / tab
 * (and the camera) is a live thumbnail. Click one, or press Alt+1..9, to switch.
 * The recording keeps running; the switch cross-fades.
 */
export function ScenesPanel({
  scenes,
  active,
  mirrorCamera,
  adding,
  brbActive,
  brbText,
  onSelect,
  onAdd,
  onRemove,
  onToggleBrb,
}: {
  scenes: SceneInfo[];
  active: string;
  mirrorCamera: boolean;
  adding: boolean;
  brbActive: boolean;
  brbText: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onToggleBrb: () => void;
}) {
  return (
    <section className="card p-3" aria-label="Scenes">
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <h3 className="text-sm font-semibold">Scenes</h3>
        <span className="hidden text-xs text-gray-500 sm:inline">Click or press Alt+1…{Math.min(scenes.length, 9)} to switch</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
        {scenes.map((s, i) => {
          const selected = s.id === active;
          return (
            <div key={s.id} className="group relative">
              <button
                type="button"
                onClick={() => onSelect(s.id)}
                aria-pressed={selected}
                title={`Show ${s.label}${i < 9 ? ` (Alt+${i + 1})` : ""}`}
                className={`block w-full overflow-hidden rounded-lg border-2 text-left transition ${
                  selected ? "border-brand" : "border-white/10 hover:border-white/30"
                }`}
              >
                <div className="relative aspect-video bg-black">
                  <LiveVideo
                    stream={s.stream}
                    mirror={s.kind === "camera" && mirrorCamera}
                    fit={s.kind === "camera" ? "cover" : "contain"}
                    className="pointer-events-none h-full w-full"
                  />
                  {selected && (
                    <span className="absolute left-1.5 top-1.5 rounded bg-brand px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                      Live
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 px-2 py-1.5 text-xs">
                  {s.kind === "camera" ? <CameraIcon className="h-3.5 w-3.5" /> : <MonitorIcon className="h-3.5 w-3.5" />}
                  <span className="truncate">{s.label}</span>
                  {i < 9 && <kbd className="ml-auto rounded bg-white/10 px-1 font-mono text-[10px] text-gray-400">{i + 1}</kbd>}
                </div>
              </button>
              {s.removable && (
                <button
                  type="button"
                  onClick={() => onRemove(s.id)}
                  title={`Stop sharing ${s.label}`}
                  aria-label={`Stop sharing ${s.label}`}
                  className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-gray-200 opacity-0 transition hover:bg-red-500 hover:text-white focus:opacity-100 group-hover:opacity-100"
                >
                  <XIcon className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={onAdd}
          disabled={adding}
          className="flex aspect-video flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-white/15 text-xs text-gray-400 transition hover:border-white/40 hover:text-white disabled:opacity-50"
        >
          {adding ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          ) : (
            <PlusIcon className="h-5 w-5" />
          )}
          {adding ? "Choose in the browser…" : "Add screen / window"}
        </button>
        <button
          type="button"
          onClick={onToggleBrb}
          aria-pressed={brbActive}
          title="Hide what you share, e.g. while typing a password (Alt+B)"
          className={`flex aspect-video flex-col items-center justify-center gap-1 rounded-lg border-2 px-2 text-center text-xs transition ${
            brbActive
              ? "border-brand bg-brand/15 text-white"
              : "border-white/10 bg-gradient-to-br from-[#1c2232] to-[#0b0d12] text-gray-300 hover:border-white/30"
          }`}
        >
          <EyeOffIcon className="h-5 w-5" />
          <span className="font-medium">{brbActive ? "Privacy screen on" : "Privacy screen"}</span>
          <span className="line-clamp-1 text-[10px] text-gray-500">
            {brbActive ? "Click to go back" : `"${brbText || "Be right back"}" · Alt+B`}
          </span>
        </button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ audio mixer

export interface MixerState {
  mic: number;
  system: number;
  micMuted: boolean;
  systemMuted: boolean;
}

export const DEFAULT_MIXER: MixerState = { mic: 1, system: 1, micMuted: false, systemMuted: false };

/** OBS-style audio mixer: a live meter, volume fader and mute button per input. */
export function AudioMixer({
  getLevels,
  value,
  onChange,
}: {
  getLevels: () => AudioLevels | null;
  value: MixerState;
  onChange: (patch: Partial<MixerState>) => void;
}) {
  const micBar = useRef<HTMLDivElement>(null);
  const sysBar = useRef<HTMLDivElement>(null);
  const has = getLevels() ?? { mic: null, system: null };

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const l = getLevels();
      if (micBar.current) micBar.current.style.width = `${Math.round((l?.mic ?? 0) * 100)}%`;
      if (sysBar.current) sysBar.current.style.width = `${Math.round((l?.system ?? 0) * 100)}%`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [getLevels]);

  if (has.mic === null && has.system === null) return null;
  return (
    <section className="card space-y-2.5 p-3" aria-label="Audio mixer">
      <h3 className="px-1 text-sm font-semibold">Audio mixer</h3>
      {has.mic !== null && (
        <Channel
          label="Microphone"
          hint="Alt+M"
          icon={<MicIcon className="h-4 w-4" />}
          barRef={micBar}
          volume={value.mic}
          muted={value.micMuted}
          onVolume={(mic) => onChange({ mic, micMuted: false })}
          onMute={() => onChange({ micMuted: !value.micMuted })}
        />
      )}
      {has.system !== null && (
        <Channel
          label="System / tab audio"
          icon={<SpeakerIcon className="h-4 w-4" />}
          barRef={sysBar}
          volume={value.system}
          muted={value.systemMuted}
          onVolume={(system) => onChange({ system, systemMuted: false })}
          onMute={() => onChange({ systemMuted: !value.systemMuted })}
        />
      )}
    </section>
  );
}

function Channel({
  label,
  hint,
  icon,
  barRef,
  volume,
  muted,
  onVolume,
  onMute,
}: {
  label: string;
  hint?: string;
  icon: React.ReactNode;
  barRef: React.RefObject<HTMLDivElement | null>;
  volume: number;
  muted: boolean;
  onVolume: (v: number) => void;
  onMute: () => void;
}) {
  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 rounded-lg bg-white/[0.04] px-3 py-2">
      <span className={`flex items-center gap-1.5 text-sm ${muted ? "text-gray-500" : "text-gray-200"}`}>
        {icon}
        {label}
      </span>
      <span className="text-right font-mono text-xs tabular-nums text-gray-400">
        {muted ? "Muted" : `${Math.round(volume * 100)}%`}
      </span>
      <button
        type="button"
        onClick={onMute}
        aria-pressed={muted}
        title={`${muted ? "Unmute" : "Mute"} ${label}${hint ? ` (${hint})` : ""}`}
        className={`row-span-2 grid h-8 w-8 place-items-center rounded-lg transition ${
          muted ? "bg-red-500/20 text-red-300" : "bg-white/5 text-gray-300 hover:bg-white/10"
        }`}
      >
        {muted ? <MuteIcon className="h-4 w-4" /> : <SpeakerIcon className="h-4 w-4" />}
      </button>
      <div className="col-span-2 space-y-1">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            ref={barRef}
            className="h-full w-0 rounded-full bg-gradient-to-r from-emerald-400 via-emerald-400 to-amber-400 transition-[width] duration-75"
          />
        </div>
        <input
          type="range"
          min={0}
          max={2}
          step={0.05}
          value={muted ? 0 : volume}
          onChange={(e) => onVolume(Number(e.target.value))}
          aria-label={`${label} volume`}
          className="w-full accent-[var(--color-brand)]"
        />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ drawing

export const PEN_COLORS = ["#ef4444", "#facc15", "#22c55e", "#3b82f6", "#ffffff"] as const;

/** Pen / highlighter for drawing on the live video (like a presenter's marker). */
export function DrawToolbar({
  tool,
  color,
  autoFade,
  onTool,
  onColor,
  onAutoFade,
  onUndo,
  onClear,
}: {
  tool: PenTool | null;
  color: string;
  autoFade: boolean;
  onTool: (t: PenTool | null) => void;
  onColor: (c: string) => void;
  onAutoFade: (v: boolean) => void;
  onUndo: () => void;
  onClear: () => void;
}) {
  const toolBtn = (t: PenTool, label: string, icon: React.ReactNode, key: string) => (
    <button
      type="button"
      onClick={() => onTool(tool === t ? null : t)}
      aria-pressed={tool === t}
      title={`${label} (${key}). Draw on the preview; Esc to stop.`}
      className={`btn px-2.5 py-1.5 ${tool === t ? "btn-primary" : "btn-secondary"}`}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
  return (
    <section className="card flex flex-wrap items-center gap-2 p-2.5" aria-label="Draw on screen">
      {toolBtn("pen", "Pen", <PenIcon />, "Alt+D")}
      {toolBtn("highlighter", "Highlight", <HighlighterIcon />, "Alt+H")}
      <div className="flex items-center gap-1.5 px-1" role="radiogroup" aria-label="Colour">
        {PEN_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={color === c}
            aria-label={`Colour ${c}`}
            onClick={() => onColor(c)}
            className={`h-6 w-6 rounded-full border-2 transition ${color === c ? "scale-110 border-white" : "border-white/20"}`}
            style={{ background: c }}
          />
        ))}
      </div>
      <button type="button" className="btn btn-ghost px-2 py-1.5" onClick={onUndo} title="Undo last drawing">
        <UndoIcon />
      </button>
      <button type="button" className="btn btn-ghost px-2 py-1.5" onClick={onClear} title="Clear all drawings (Alt+X)">
        <TrashIcon />
      </button>
      <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-gray-300">
        <input
          type="checkbox"
          className="accent-[var(--color-brand)]"
          checked={autoFade}
          onChange={(e) => onAutoFade(e.target.checked)}
        />
        Fade after 3 s
      </label>
    </section>
  );
}
