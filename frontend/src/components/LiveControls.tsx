"use client";

import { useEffect, useRef } from "react";
import LiveVideo from "./LiveVideo";
import {
  CameraIcon,
  EyeOffIcon,
  HighlighterIcon,
  LaserIcon,
  MicIcon,
  MonitorIcon,
  MuteIcon,
  PenIcon,
  PlusIcon,
  SpeakerIcon,
  SpotlightIcon,
  TrashIcon,
  UndoIcon,
  XIcon,
} from "./icons";
import { Spinner } from "./ui";
import { type TFunction, useT } from "@/lib/i18n";
import type { AudioLevels, PenTool, SceneInfo } from "@/lib/recorder";

// ------------------------------------------------------------------ scenes

/** "Screen 2" / "Window 1" / "Tab 3" / "Camera", in the interface language. */
export function sceneLabel(s: SceneInfo, t: TFunction): string {
  if (s.kind === "camera") return t("scene.camera");
  const m = /^(Screen|Window|Tab) (\d+)$/.exec(s.label);
  if (!m) return s.label;
  const key = m[1] === "Window" ? "scene.window" : m[1] === "Tab" ? "scene.tab" : "scene.screen";
  return t(key, { n: m[2] });
}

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
  const t = useT();
  return (
    <section className="card p-3" aria-label={t("scenes.title")}>
      <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
        <h3 className="text-sm font-semibold">{t("scenes.title")}</h3>
        <span className="hidden text-xs text-muted sm:inline">
          {scenes.length > 1 ? t("scenes.hint", { n: Math.min(scenes.length, 9) }) : t("scenes.addHint")}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
        {scenes.map((s, i) => {
          const selected = s.id === active;
          const label = sceneLabel(s, t);
          return (
            <div key={s.id} className="group relative">
              <button
                type="button"
                onClick={() => onSelect(s.id)}
                aria-pressed={selected}
                title={i < 9 ? `${label} (Alt+${i + 1})` : label}
                className={`block w-full overflow-hidden rounded-lg border-2 text-left transition ${
                  selected ? "border-brand" : "border-line hover:border-white/30"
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
                      {t("scenes.live")}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 px-2 py-1.5 text-xs">
                  {s.kind === "camera" ? <CameraIcon className="h-3.5 w-3.5" /> : <MonitorIcon className="h-3.5 w-3.5" />}
                  <span className="truncate">{label}</span>
                  {i < 9 && <kbd className="ml-auto">{i + 1}</kbd>}
                </div>
              </button>
              {s.removable && (
                <button
                  type="button"
                  onClick={() => onRemove(s.id)}
                  title={t("scenes.stopSharing", { name: label })}
                  aria-label={t("scenes.stopSharing", { name: label })}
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
          className="flex aspect-video flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-white/15 px-2 text-center text-xs text-muted transition hover:border-white/40 hover:text-white disabled:opacity-50"
        >
          {adding ? <Spinner /> : <PlusIcon className="h-5 w-5" />}
          {adding ? t("scenes.choosing") : t("scenes.add")}
        </button>
        <button
          type="button"
          onClick={onToggleBrb}
          aria-pressed={brbActive}
          title={t("scenes.privacyTitle")}
          className={`flex aspect-video flex-col items-center justify-center gap-1 rounded-lg border-2 px-2 text-center text-xs transition ${
            brbActive
              ? "border-brand bg-brand/15 text-white"
              : "border-line bg-gradient-to-br from-[#1c2232] to-ink text-gray-300 hover:border-white/30"
          }`}
        >
          <EyeOffIcon className="h-5 w-5" />
          <span className="font-medium">{brbActive ? t("scenes.privacyOn") : t("scenes.privacy")}</span>
          <span className="line-clamp-1 text-[10px] text-muted">
            {brbActive ? t("scenes.privacyBack") : `“${brbText || t("brb.default")}” · Alt+B`}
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
  const t = useT();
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
    <section className="card space-y-2 p-3" aria-label={t("mixer.title")}>
      <h3 className="px-1 text-sm font-semibold">{t("mixer.title")}</h3>
      {has.mic !== null && (
        <Channel
          label={t("mixer.mic")}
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
          label={t("mixer.system")}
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
  const t = useT();
  const action = muted ? t("mixer.unmute", { name: label }) : t("mixer.mute", { name: label });
  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 rounded-lg bg-white/[0.04] px-3 py-2">
      <span className={`flex min-w-0 items-center gap-1.5 text-sm ${muted ? "text-muted" : "text-gray-200"}`}>
        {icon}
        <span className="truncate">{label}</span>
      </span>
      <span className="text-right font-mono text-xs tabular-nums text-muted">
        {muted ? t("mixer.muted") : `${Math.round(volume * 100)}%`}
      </span>
      <button
        type="button"
        onClick={onMute}
        aria-pressed={muted}
        title={hint ? `${action} (${hint})` : action}
        aria-label={action}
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
          aria-label={t("mixer.volume", { name: label })}
          className="w-full accent-[var(--color-brand)]"
        />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ presenter tools

export const PEN_COLORS = ["#f04438", "#facc15", "#22c55e", "#3b82f6", "#ffffff"] as const;

/**
 * Presenter tools for the live video: pen and highlighter leave marks; the laser pointer and
 * spotlight follow your pointer over the preview, and clicks show a ripple in the recording.
 */
export function PresenterToolbar({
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
  const t = useT();
  const toolBtn = (id: PenTool, label: string, icon: React.ReactNode, key: string, help: string) => (
    <button
      type="button"
      onClick={() => onTool(tool === id ? null : id)}
      aria-pressed={tool === id}
      title={`${label} (${key}) · ${help}`}
      className={`btn px-2.5 py-1.5 ${tool === id ? "bg-white text-black hover:bg-white" : "btn-ghost"}`}
    >
      {icon}
      <span className="hidden md:inline">{label}</span>
    </button>
  );
  const drawing = tool === "pen" || tool === "highlighter";
  return (
    <section className="card flex flex-wrap items-center gap-1 p-1.5" aria-label={t("tools.title")}>
      {toolBtn("pen", t("tools.pen"), <PenIcon />, "Alt+D", t("tools.drawHelp"))}
      {toolBtn("highlighter", t("tools.highlight"), <HighlighterIcon />, "Alt+H", t("tools.drawHelp"))}
      {toolBtn("laser", t("tools.laser"), <LaserIcon />, "Alt+L", t("tools.pointerHelp"))}
      {toolBtn("spotlight", t("tools.spotlight"), <SpotlightIcon />, "Alt+S", t("tools.pointerHelp"))}
      <span className="mx-1 h-6 w-px bg-line" aria-hidden="true" />
      <div className="flex items-center gap-1.5 px-1" role="radiogroup" aria-label={t("tools.colour")}>
        {PEN_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={color === c}
            aria-label={t("tools.colourN", { c })}
            onClick={() => onColor(c)}
            className={`h-5 w-5 rounded-full border-2 transition ${color === c ? "scale-125 border-white" : "border-white/20"}`}
            style={{ background: c }}
          />
        ))}
      </div>
      <span className="mx-1 h-6 w-px bg-line" aria-hidden="true" />
      <button type="button" className="btn btn-ghost btn-icon" onClick={onUndo} title={t("tools.undo")} aria-label={t("tools.undo")}>
        <UndoIcon />
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-icon"
        onClick={onClear}
        title={`${t("tools.clear")} (Alt+X)`}
        aria-label={t("tools.clear")}
      >
        <TrashIcon />
      </button>
      <label className="ml-auto flex cursor-pointer items-center gap-1.5 px-2 text-xs text-gray-300">
        <input
          type="checkbox"
          className="accent-[var(--color-brand)]"
          checked={autoFade}
          onChange={(e) => onAutoFade(e.target.checked)}
        />
        {t("tools.fade")}
      </label>
      {tool && (
        <p className="w-full px-2 pb-1 text-xs text-muted">
          {drawing ? t("tools.drawActive") : t("tools.pointerActive")}
        </p>
      )}
    </section>
  );
}
