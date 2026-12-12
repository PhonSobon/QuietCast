"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LiveVideo from "./LiveVideo";
import { AudioMixer, DEFAULT_MIXER, type MixerState, PEN_COLORS, PresenterToolbar, ScenesPanel } from "./LiveControls";
import MicMeter from "./MicMeter";
import ReviewPanel, { type ReviewResult } from "./ReviewPanel";
import {
  CameraIcon,
  CaptionsIcon,
  EyeOffIcon,
  KeyboardIcon,
  MicIcon,
  MonitorIcon,
  MoveIcon,
  MuteIcon,
  PauseIcon,
  PlayIcon,
  SpeakerIcon,
  StatusDot,
  StopIcon,
  TypeIcon,
} from "./icons";
import { Alert, Field, Group, Row, Segmented, Spinner, Tabs, Toggle } from "./ui";
import { type Health, health } from "@/lib/api";
import { formatDuration } from "@/lib/format";
import { type TFunction, useT } from "@/lib/i18n";
import {
  BRB_SCENE,
  type FormatOption,
  type Mode,
  OVERLAY_SIZE,
  type OverlayOptions,
  type PenTool,
  RecordingSession,
  type SceneInfo,
  getSupportedFormats,
  isPointerTool,
  isRecordingSupported,
  isScreenCaptureSupported,
  overlayAspect,
} from "@/lib/recorder";
import { type Settings, useSettings } from "@/lib/settings";

type Phase = "setup" | "preparing" | "countdown" | "recording" | "paused" | "review";

type Tab = "video" | "camera" | "overlays" | "options";

/** getUserMedia / getDisplayMedia errors in the interface language. */
function mediaError(err: unknown, t: TFunction): string {
  if (err instanceof DOMException) {
    const key = (
      {
        NotAllowedError: "err.denied",
        NotFoundError: "err.notFound",
        NotReadableError: "err.inUse",
        OverconstrainedError: "err.overconstrained",
        NotSupportedError: "err.unsupported",
      } as const
    )[err.name as "NotAllowedError"];
    if (key) return t(key);
    return err.message || err.name;
  }
  return err instanceof Error ? err.message : String(err);
}

export default function Recorder() {
  const t = useT();
  const { settings, update, updateOverlay, updateDecorations } = useSettings();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [phase, setPhase] = useState<Phase>("setup");
  const [error, setError] = useState<string | null>(null);
  const [formats, setFormats] = useState<FormatOption[]>([]);
  const [support, setSupport] = useState({ recording: true, screen: true });
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [camPreview, setCamPreview] = useState<MediaStream | null>(null);
  const [micPreview, setMicPreview] = useState<MediaStream | null>(null);
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [saved, setSaved] = useState(false);
  const [transcriber, setTranscriber] = useState<Health["transcriber"] | null>(null);
  const [liveAspect, setLiveAspect] = useState(16 / 9);
  const [tab, setTab] = useState<Tab>("video");
  const [scenes, setScenes] = useState<SceneInfo[]>([]);
  const [activeScene, setActiveScene] = useState("");
  const [addingScreen, setAddingScreen] = useState(false);
  const [mixer, setMixer] = useState<MixerState>(DEFAULT_MIXER);
  const [penTool, setPenTool] = useState<PenTool | null>(null);
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0]);
  const [autoFade, setAutoFade] = useState(true);
  /** The scene to return to when the privacy screen is turned off. */
  const lastSceneRef = useRef("");

  const sessionRef = useRef<RecordingSession | null>(null);
  const finishingRef = useRef(false);

  const usesScreen = settings.mode !== "camera";
  const usesCamera = settings.mode !== "screen";

  // ---- capability detection (client only) ----
  useEffect(() => {
    setFormats(getSupportedFormats());
    const screen = isScreenCaptureSupported();
    setSupport({ recording: isRecordingSupported(), screen });
    if (!screen && settingsRef.current.mode !== "camera") update({ mode: "camera" });
  }, [update]);

  // Is the speech-to-text service available on the backend?
  useEffect(() => {
    health()
      .then((h) => setTranscriber(h.transcriber))
      .catch(() => setTranscriber({ available: false, languages: null, error: null }));
  }, []);

  // Fall back to an available container if the saved one isn't supported
  useEffect(() => {
    if (formats.length && !formats.some((f) => f.id === settings.format)) {
      update({ format: formats[0].id });
    }
  }, [formats, settings.format, update]);

  // ---- devices ----
  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const list = await navigator.mediaDevices.enumerateDevices();
    setCams(list.filter((d) => d.kind === "videoinput" && d.deviceId));
    setMics(list.filter((d) => d.kind === "audioinput" && d.deviceId));
  }, []);

  useEffect(() => {
    refreshDevices();
    navigator.mediaDevices?.addEventListener("devicechange", refreshDevices);
    return () => navigator.mediaDevices?.removeEventListener("devicechange", refreshDevices);
  }, [refreshDevices]);

  // ---- setup previews (camera + mic level) ----
  const tRef = useRef(t);
  tRef.current = t;
  useEffect(() => {
    if (phase !== "setup" || !usesCamera || !support.recording) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    const id = settings.cameraDeviceId;
    navigator.mediaDevices
      .getUserMedia({
        video: { deviceId: id ? { exact: id } : undefined, width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((tr) => tr.stop());
        stream = s;
        setCamPreview(s);
        refreshDevices();
      })
      .catch((e) => {
        if (cancelled) return;
        if (id && (e as DOMException).name === "OverconstrainedError") update({ cameraDeviceId: "" });
        else setError(`${tRef.current("src.camera")}: ${mediaError(e, tRef.current)}`);
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((tr) => tr.stop());
      setCamPreview(null);
    };
  }, [phase, usesCamera, settings.cameraDeviceId, support.recording, refreshDevices, update]);

  useEffect(() => {
    if (phase !== "setup" || !settings.mic || !support.recording) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    const id = settings.micDeviceId;
    navigator.mediaDevices
      .getUserMedia({ audio: { deviceId: id ? { exact: id } : undefined } })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((tr) => tr.stop());
        stream = s;
        setMicPreview(s);
        refreshDevices();
      })
      .catch((e) => {
        if (cancelled) return;
        if (id && (e as DOMException).name === "OverconstrainedError") update({ micDeviceId: "" });
        else setError(`${tRef.current("src.mic")}: ${mediaError(e, tRef.current)}`);
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((tr) => tr.stop());
      setMicPreview(null);
    };
  }, [phase, settings.mic, settings.micDeviceId, support.recording, refreshDevices, update]);

  // ---- recording flow ----
  const finish = useCallback(async () => {
    const s = sessionRef.current;
    if (!s || finishingRef.current) return;
    finishingRef.current = true;
    try {
      if (s.state === "idle") {
        // stopped before recording began (e.g. during countdown)
        s.cancel();
        setPhase("setup");
        return;
      }
      const r = await s.stop();
      setResult({ ...r, url: URL.createObjectURL(r.blob), mode: settingsRef.current.mode });
      setSaved(false);
      setPhase("review");
    } catch (e) {
      setError(mediaError(e, tRef.current));
      setPhase("setup");
    } finally {
      sessionRef.current = null;
      finishingRef.current = false;
      setLiveStream(null);
      setScenes([]);
      setPenTool(null);
    }
  }, []);

  const begin = useCallback(() => {
    const s = sessionRef.current;
    if (!s) return;
    try {
      s.start();
      setElapsedMs(0);
      setPhase("recording");
    } catch (e) {
      s.cancel();
      sessionRef.current = null;
      setLiveStream(null);
      setError(mediaError(e, tRef.current));
      setPhase("setup");
    }
  }, []);

  const startRecording = async () => {
    setError(null);
    const st = settingsRef.current;
    const fmt = formats.find((f) => f.id === st.format) ?? formats[0];
    setPhase("preparing"); // releases the setup previews
    const session = new RecordingSession({
      mode: st.mode,
      resolution: st.resolution,
      fps: st.fps,
      displaySurface: st.displaySurface,
      mic: st.mic,
      micDeviceId: st.micDeviceId || undefined,
      noiseSuppression: st.noiseSuppression,
      systemAudio: st.systemAudio && st.mode !== "camera",
      cameraDeviceId: st.cameraDeviceId || undefined,
      mimeType: fmt?.mimeType ?? "",
      overlay: st.overlay,
      decorations: st.decorations,
    });
    sessionRef.current = session;
    session.onSourceEnded = () => void finish();
    const syncScenes = () => {
      if (sessionRef.current !== session) return;
      setScenes(session.getScenes());
      setActiveScene(session.activeScene);
    };
    session.onScenesChange = syncScenes;
    setMixer(DEFAULT_MIXER);
    setPenTool(null);
    session.setAutoFade(autoFade);
    try {
      const out = await session.prepare();
      syncScenes();
      setLiveAspect(session.width && session.height ? session.width / session.height : 16 / 9);
      setLiveStream(out);
    } catch (e) {
      sessionRef.current = null;
      // closing the browser's screen picker is a choice, not an error
      if (!(e instanceof DOMException && e.name === "NotAllowedError" && st.mode !== "camera")) {
        setError(mediaError(e, tRef.current));
      }
      setPhase("setup");
      return;
    }
    if (st.countdown > 0) {
      setCountdown(st.countdown);
      setPhase("countdown");
    } else {
      begin();
    }
  };

  // countdown ticks
  useEffect(() => {
    if (phase !== "countdown") return;
    if (countdown <= 0) {
      begin();
      return;
    }
    const id = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [phase, countdown, begin]);

  // elapsed timer + auto-stop
  useEffect(() => {
    if (phase !== "recording" && phase !== "paused") return;
    const id = setInterval(() => {
      const s = sessionRef.current;
      if (!s) return;
      const ms = s.elapsedMs();
      setElapsedMs(ms);
      const limit = settingsRef.current.autoStopMin;
      if (limit > 0 && ms >= limit * 60_000) void finish();
    }, 250);
    return () => clearInterval(id);
  }, [phase, finish]);

  // live overlay changes while recording
  useEffect(() => {
    sessionRef.current?.updateOverlay(settings.overlay);
  }, [settings.overlay]);

  // audio mixer -> session
  useEffect(() => {
    const s = sessionRef.current;
    s?.setMicVolume(mixer.micMuted ? 0 : mixer.mic);
    s?.setSystemVolume(mixer.systemMuted ? 0 : mixer.system);
  }, [mixer, liveStream]);

  const getLevels = useCallback(() => sessionRef.current?.getLevels() ?? null, []);

  // overlays (title / logo / privacy text) -> session, live
  useEffect(() => {
    sessionRef.current?.updateDecorations(settings.decorations);
  }, [settings.decorations]);

  useEffect(() => {
    sessionRef.current?.setAutoFade(autoFade);
  }, [autoFade]);

  // hide the laser / spotlight when another tool is picked
  useEffect(() => {
    if (!isPointerTool(penTool)) sessionRef.current?.movePointer(null, "");
  }, [penTool]);

  useEffect(() => {
    if (activeScene && activeScene !== BRB_SCENE) lastSceneRef.current = activeScene;
  }, [activeScene]);

  const toggleBrb = useCallback(() => {
    const s = sessionRef.current;
    if (!s) return;
    if (s.activeScene === BRB_SCENE) {
      const back = lastSceneRef.current || s.getScenes()[0]?.id;
      if (back) s.setActiveScene(back);
    } else {
      s.setActiveScene(BRB_SCENE);
    }
  }, []);

  const pickLogo = async (file: File | undefined) => {
    if (!file) return;
    try {
      updateDecorations({ logo: { src: await resizeImage(file, 400), enabled: true } });
    } catch {
      setError(t("err.image"));
    }
  };

  const selectScene = useCallback((id: string) => sessionRef.current?.setActiveScene(id), []);

  const addScreen = async () => {
    const s = sessionRef.current;
    if (!s || addingScreen) return;
    setAddingScreen(true);
    try {
      await s.addScreen();
    } catch (e) {
      // closing the browser's picker is not an error
      if (!(e instanceof DOMException && e.name === "NotAllowedError")) setError(mediaError(e, t));
    } finally {
      setAddingScreen(false);
    }
  };

  // tab title shows the timer (handy when recording another window)
  useEffect(() => {
    const base = "QuietCast";
    if (phase === "recording") document.title = `● ${formatDuration(elapsedMs / 1000)} · ${base}`;
    else if (phase === "paused") document.title = `❚❚ ${formatDuration(elapsedMs / 1000)} · ${base}`;
    else document.title = base;
    return () => {
      document.title = base;
    };
  }, [phase, elapsedMs]);

  // warn before leaving with an active or unsaved recording
  useEffect(() => {
    const busy = ["preparing", "countdown", "recording", "paused"].includes(phase) || (phase === "review" && !saved);
    if (!busy) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [phase, saved]);

  // cleanup on unmount
  useEffect(() => () => sessionRef.current?.cancel(), []);

  const togglePause = () => {
    const s = sessionRef.current;
    if (!s) return;
    if (phase === "recording") {
      s.pause();
      setPhase("paused");
    } else if (phase === "paused") {
      s.resume();
      setPhase("recording");
    }
  };

  const toggleTool = (tool: PenTool) => setPenTool((cur) => (cur === tool ? null : tool));

  // OBS-style hotkeys while recording (work when this window has focus)
  const hotkeys = useRef({ scenes, togglePause, mode: settings.mode, toggleBrb });
  hotkeys.current = { scenes, togglePause, mode: settings.mode, toggleBrb };
  useEffect(() => {
    if (phase !== "recording" && phase !== "paused" && phase !== "countdown") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.altKey) {
        setPenTool(null);
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      const h = hotkeys.current;
      const digit = /^Digit([1-9])$/.exec(e.code);
      if (digit) {
        const scene = h.scenes[Number(digit[1]) - 1];
        if (scene) selectScene(scene.id);
      } else if (e.code === "KeyM") {
        setMixer((m) => ({ ...m, micMuted: !m.micMuted }));
      } else if (e.code === "KeyC" && h.mode === "screen_camera") {
        updateOverlay({ visible: !settingsRef.current.overlay.visible });
      } else if (e.code === "KeyP") {
        h.togglePause();
      } else if (e.code === "KeyB") {
        h.toggleBrb();
      } else if (e.code === "KeyD") {
        setPenTool((x) => (x === "pen" ? null : "pen"));
      } else if (e.code === "KeyH") {
        setPenTool((x) => (x === "highlighter" ? null : "highlighter"));
      } else if (e.code === "KeyL") {
        setPenTool((x) => (x === "laser" ? null : "laser"));
      } else if (e.code === "KeyS") {
        setPenTool((x) => (x === "spotlight" ? null : "spotlight"));
      } else if (e.code === "KeyX") {
        sessionRef.current?.clearStrokes();
      } else {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, selectScene, updateOverlay]);

  const resetToSetup = () => {
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
    setPhase("setup");
  };

  // ---- render ----
  if (!support.recording) {
    return (
      <div className="card mx-auto mt-10 max-w-lg p-8 text-center">
        <h2 className="text-lg font-semibold">{t("unsupported.title")}</h2>
        <p className="mt-2 text-sm text-muted">{t("unsupported.body")}</p>
      </div>
    );
  }

  if (phase === "review" && result) {
    return (
      <ReviewPanel
        result={result}
        autoUpload={settings.autoUpload}
        autoTranscribe={settings.autoTranscribe && !!transcriber?.available}
        transcriberAvailable={!!transcriber?.available}
        onSaved={() => setSaved(true)}
        onDone={resetToSetup}
      />
    );
  }

  const live = phase === "recording" || phase === "paused";
  const busy = phase !== "setup";
  // while recording only the settings that apply live are shown
  const tabs: { id: Tab; label: string; badge?: boolean }[] = busy
    ? [
        ...(settings.mode === "screen_camera" ? [{ id: "camera" as Tab, label: t("tab.camera") }] : []),
        { id: "overlays", label: t("tab.overlays") },
      ]
    : [
        { id: "video", label: t("tab.video") },
        ...(usesCamera ? [{ id: "camera" as Tab, label: t("tab.camera") }] : []),
        {
          id: "overlays",
          label: t("tab.overlays"),
          badge: settings.decorations.title.enabled || settings.decorations.logo.enabled,
        },
        { id: "options", label: t("tab.options"), badge: settings.autoTranscribe && !!transcriber?.available },
      ];
  const currentTab: Tab = tabs.some((x) => x.id === tab) ? tab : tabs[0].id;

  return (
    <div className="space-y-5">
      {!busy && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{t("rec.title")}</h1>
            <p className="text-sm text-muted">{t("rec.subtitle")}</p>
          </div>
        </div>
      )}

      {(live || phase === "countdown") && (
        <LiveBar
          phase={phase}
          elapsedMs={elapsedMs}
          limitMin={settings.autoStopMin}
          countdown={countdown}
          micMuted={mixer.micMuted}
          hasMic={settings.mic}
          bubble={settings.mode === "screen_camera" ? settings.overlay.visible : null}
          brb={activeScene === BRB_SCENE}
          onPause={togglePause}
          onStop={() => void finish()}
          onMute={() => setMixer((m) => ({ ...m, micMuted: !m.micMuted }))}
          onBubble={() => updateOverlay({ visible: !settings.overlay.visible })}
          onBrb={toggleBrb}
        />
      )}

      {error && (
        <Alert onClose={() => setError(null)}>{error}</Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Left: preview and controls */}
        <div className="min-w-0 space-y-4">
          {!busy && (
            <ModePicker
              value={settings.mode}
              disabled={busy}
              screenSupported={support.screen}
              onChange={(mode) => update({ mode })}
            />
          )}

          <Stage
            phase={phase}
            settings={settings}
            camPreview={camPreview}
            liveStream={liveStream}
            aspect={liveStream ? liveAspect : 16 / 9}
            countdown={countdown}
            onMoveCamera={(x, y) => updateOverlay({ x, y })}
            pen={
              penTool && liveStream
                ? {
                    tool: penTool,
                    begin: (x, y) => sessionRef.current?.beginStroke(penTool, penColor, x, y),
                    move: (x, y) => sessionRef.current?.extendStroke(x, y),
                    end: () => sessionRef.current?.endStroke(),
                    hover: (x, y) => isPointerTool(penTool) && sessionRef.current?.movePointer(penTool, penColor, x, y),
                    leave: () => sessionRef.current?.movePointer(null, ""),
                    click: (x, y) => sessionRef.current?.clickRipple(x, y, penColor),
                  }
                : null
            }
          />

          {phase === "setup" && (
            <SourceDock
              settings={settings}
              usesCamera={usesCamera}
              usesScreen={usesScreen}
              cams={cams}
              mics={mics}
              micPreview={micPreview}
              canStart={formats.length > 0}
              onUpdate={update}
              onStart={startRecording}
            />
          )}

          {phase === "preparing" && (
            <div className="card flex items-center gap-3 p-4 text-sm text-gray-300">
              <Spinner /> {usesScreen ? t("rec.preparingScreen") : t("rec.preparing")}
            </div>
          )}

          {live && (
            <PresenterToolbar
              tool={penTool}
              color={penColor}
              autoFade={autoFade}
              onTool={(x) => (x ? toggleTool(x) : setPenTool(null))}
              onColor={(c) => {
                setPenColor(c);
                if (!penTool) setPenTool("pen");
              }}
              onAutoFade={setAutoFade}
              onUndo={() => sessionRef.current?.undoStroke()}
              onClear={() => sessionRef.current?.clearStrokes()}
            />
          )}

          {(live || phase === "countdown") && scenes.length > 0 && (
            <ScenesPanel
              scenes={scenes}
              active={activeScene}
              mirrorCamera={settings.overlay.mirror}
              adding={addingScreen}
              brbActive={activeScene === BRB_SCENE}
              brbText={settings.decorations.brbText}
              onSelect={selectScene}
              onAdd={() => void addScreen()}
              onRemove={(id) => sessionRef.current?.removeScreen(id)}
              onToggleBrb={toggleBrb}
            />
          )}
        </div>

        {/* Right: mixer while recording, then compact tabbed settings */}
        <div className="space-y-4">
          {(live || phase === "countdown") && (
            <AudioMixer getLevels={getLevels} value={mixer} onChange={(patch) => setMixer((m) => ({ ...m, ...patch }))} />
          )}

          <aside className="card h-fit overflow-hidden">
            {busy && (
              <p className="border-b border-line px-4 py-2.5 text-xs text-muted">{t("settings.liveNote")}</p>
            )}
            <Tabs value={currentTab} onChange={setTab} tabs={tabs} />

            <div className="space-y-4 p-4">
              {currentTab === "video" && (
                <>
                  <Row label={t("set.quality")}>
                    <select
                      className="select"
                      value={settings.resolution}
                      onChange={(e) => update({ resolution: e.target.value as Settings["resolution"] })}
                    >
                      <option value="720p">720p HD</option>
                      <option value="1080p">1080p Full HD</option>
                      <option value="1440p">1440p 2K</option>
                    </select>
                  </Row>
                  <Row label={t("set.fps")}>
                    <Segmented
                      value={settings.fps}
                      label={t("set.fps")}
                      onChange={(fps) => update({ fps })}
                      options={[
                        { value: 30, label: "30 fps" },
                        { value: 60, label: "60 fps" },
                      ]}
                    />
                  </Row>
                  {usesScreen && (
                    <Row label={t("set.share")}>
                      <select
                        className="select"
                        value={settings.displaySurface}
                        onChange={(e) => update({ displaySurface: e.target.value as Settings["displaySurface"] })}
                      >
                        <option value="any">{t("set.share.any")}</option>
                        <option value="monitor">{t("set.share.monitor")}</option>
                        <option value="window">{t("set.share.window")}</option>
                        <option value="browser">{t("set.share.browser")}</option>
                      </select>
                    </Row>
                  )}
                  <Row label={t("set.format")}>
                    <select
                      className="select"
                      disabled={formats.length < 2}
                      value={settings.format}
                      onChange={(e) => update({ format: e.target.value as Settings["format"] })}
                    >
                      {formats.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.id === "mp4" ? t("set.format.mp4") : f.label}
                        </option>
                      ))}
                    </select>
                  </Row>
                </>
              )}

              {currentTab === "camera" && usesCamera && (
                <>
                  {settings.mode === "screen_camera" && (
                    <>
                      <Toggle
                        label={t("cam.show")}
                        hint="Alt+C"
                        checked={settings.overlay.visible}
                        onChange={(visible) => updateOverlay({ visible })}
                      />
                      <Row label={t("cam.size")}>
                        <Segmented
                          value={settings.overlay.size}
                          label={t("cam.size")}
                          onChange={(size) => updateOverlay({ size })}
                          options={[
                            { value: "small", label: "S" },
                            { value: "medium", label: "M" },
                            { value: "large", label: "L" },
                          ]}
                        />
                      </Row>
                      <Row label={t("cam.shape")}>
                        <Segmented
                          value={settings.overlay.shape}
                          label={t("cam.shape")}
                          onChange={(shape) => updateOverlay({ shape })}
                          options={[
                            { value: "circle", label: t("cam.circle") },
                            { value: "rounded", label: t("cam.rounded") },
                            { value: "square", label: t("cam.square") },
                          ]}
                        />
                      </Row>
                    </>
                  )}
                  <Toggle label={t("cam.mirror")} checked={settings.overlay.mirror} onChange={(mirror) => updateOverlay({ mirror })} />
                  {settings.mode === "screen_camera" && (
                    <p className="flex items-center gap-2 rounded-lg bg-white/[0.04] px-3 py-2 text-xs text-muted">
                      <MoveIcon className="h-3.5 w-3.5" /> {t("cam.dragHint")}
                    </p>
                  )}
                </>
              )}

              {currentTab === "overlays" && (
                <OverlaySettings settings={settings} updateDecorations={updateDecorations} onPickLogo={pickLogo} />
              )}

              {currentTab === "options" && (
                <>
                  <Group title={t("opt.recording")}>
                    <Row label={t("opt.countdown")}>
                      <Segmented
                        value={settings.countdown}
                        label={t("opt.countdown")}
                        onChange={(countdown) => update({ countdown })}
                        options={[
                          { value: 0, label: t("opt.off") },
                          { value: 3, label: "3s" },
                          { value: 5, label: "5s" },
                          { value: 10, label: "10s" },
                        ]}
                      />
                    </Row>
                    <Row label={t("opt.autoStop")}>
                      <select
                        className="select"
                        value={settings.autoStopMin}
                        onChange={(e) => update({ autoStopMin: Number(e.target.value) })}
                      >
                        <option value={0}>{t("opt.never")}</option>
                        {[1, 5, 10, 15, 30, 60, 120].map((m) => (
                          <option key={m} value={m}>
                            {t("opt.afterMin", { n: m })}
                          </option>
                        ))}
                      </select>
                    </Row>
                    {settings.mic && (
                      <Toggle
                        label={t("opt.noise")}
                        hint={t("opt.noiseHint")}
                        checked={settings.noiseSuppression}
                        onChange={(noiseSuppression) => update({ noiseSuppression })}
                      />
                    )}
                  </Group>
                  <Group title={t("opt.after")}>
                    <Toggle
                      label={t("opt.autoSave")}
                      hint={t("opt.autoSaveHint")}
                      checked={settings.autoUpload}
                      onChange={(autoUpload) => update({ autoUpload })}
                    />
                    <div className="space-y-1.5">
                      <Toggle
                        label={t("opt.subtitles")}
                        icon={<CaptionsIcon />}
                        hint={t("opt.subtitlesHint")}
                        checked={settings.autoTranscribe}
                        disabled={!transcriber?.available}
                        onChange={(autoTranscribe) => update({ autoTranscribe })}
                      />
                      <p
                        className={`flex items-center gap-1.5 text-xs ${
                          transcriber?.available ? "text-emerald-400" : "text-amber-300/80"
                        }`}
                      >
                        {transcriber !== null && <StatusDot on={transcriber.available} />}
                        {transcriber === null
                          ? t("svc.checking")
                          : transcriber.available
                            ? t("svc.ready")
                            : t("svc.off")}
                      </p>
                    </div>
                  </Group>
                </>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ live bar

/** Sticky bar while recording: timer and the actions you need without scrolling. */
function LiveBar({
  phase,
  elapsedMs,
  limitMin,
  countdown,
  micMuted,
  hasMic,
  bubble,
  brb,
  onPause,
  onStop,
  onMute,
  onBubble,
  onBrb,
}: {
  phase: Phase;
  elapsedMs: number;
  limitMin: number;
  countdown: number;
  micMuted: boolean;
  hasMic: boolean;
  /** Camera bubble visible? null when there is no bubble (not screen + camera). */
  bubble: boolean | null;
  brb: boolean;
  onPause: () => void;
  onStop: () => void;
  onMute: () => void;
  onBubble: () => void;
  onBrb: () => void;
}) {
  const t = useT();
  const counting = phase === "countdown";
  const toggle = (on: boolean, label: string, key: string, icon: React.ReactNode, onClick: () => void, warn = false) => (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      title={`${label} (${key})`}
      className={`btn px-2.5 ${on ? (warn ? "bg-red-500/20 text-red-200 hover:bg-red-500/30" : "bg-white/15 text-white") : "btn-ghost"}`}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
  return (
    <div className="sticky top-16 z-20 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface/95 p-2 shadow-xl shadow-black/40 backdrop-blur">
      <div className="flex items-center gap-2.5 px-2 font-mono text-lg tabular-nums" aria-live="off">
        <span
          className={`h-3 w-3 rounded-full ${
            phase === "recording" ? "animate-pulse bg-brand" : counting ? "bg-white/40" : "bg-amber-400"
          }`}
        />
        {counting ? (
          <span className="font-sans text-sm text-gray-300">{t("live.startsIn", { n: countdown })}</span>
        ) : (
          <>
            {formatDuration(elapsedMs / 1000)}
            {limitMin > 0 && <span className="text-xs text-muted">/ {formatDuration(limitMin * 60)}</span>}
            {phase === "paused" && <span className="chip font-sans text-amber-200">{t("live.paused")}</span>}
          </>
        )}
      </div>

      {!counting && (
        <div className="flex flex-wrap items-center gap-1">
          {hasMic && toggle(micMuted, micMuted ? t("live.micOff") : t("live.micOn"), "Alt+M", micMuted ? <MuteIcon /> : <MicIcon />, onMute, true)}
          {bubble !== null && toggle(bubble, t("live.camera"), "Alt+C", <CameraIcon />, onBubble)}
          {toggle(brb, t("live.privacy"), "Alt+B", <EyeOffIcon />, onBrb)}
          <ShortcutsHelp />
        </div>
      )}

      <div className="ml-auto flex items-center gap-2">
        {counting ? (
          <button className="btn btn-secondary" onClick={onStop}>
            {t("common.cancel")}
          </button>
        ) : (
          <>
            <button className="btn btn-secondary" onClick={onPause} title={`${phase === "paused" ? t("live.resume") : t("live.pause")} (Alt+P)`}>
              {phase === "paused" ? <PlayIcon /> : <PauseIcon />}
              {phase === "paused" ? t("live.resume") : t("live.pause")}
            </button>
            <button className="btn btn-primary" onClick={onStop}>
              <StopIcon /> {t("live.stop")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function ShortcutsHelp() {
  const t = useT();
  const rows: [string, string][] = [
    ["Alt+1…9", t("keys.scene")],
    ["Alt+P", t("keys.pause")],
    ["Alt+M", t("keys.mute")],
    ["Alt+C", t("keys.camera")],
    ["Alt+B", t("keys.privacy")],
    ["Alt+D", t("tools.pen")],
    ["Alt+H", t("tools.highlight")],
    ["Alt+L", t("tools.laser")],
    ["Alt+S", t("tools.spotlight")],
    ["Alt+X", t("tools.clear")],
    ["Esc", t("keys.esc")],
  ];
  return (
    <details className="relative">
      <summary
        className="btn btn-ghost btn-icon cursor-pointer list-none [&::-webkit-details-marker]:hidden"
        title={t("keys.title")}
        aria-label={t("keys.title")}
      >
        <KeyboardIcon />
      </summary>
      <div className="card animate-pop absolute left-0 top-11 z-30 w-72 p-3 shadow-2xl shadow-black/50">
        <p className="mb-2 text-xs text-muted">{t("keys.note")}</p>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 text-sm">
          {rows.map(([k, label]) => (
            <div key={k} className="contents">
              <dt>
                <kbd>{k}</kbd>
              </dt>
              <dd className="text-gray-300">{label}</dd>
            </div>
          ))}
        </dl>
      </div>
    </details>
  );
}

// ------------------------------------------------------------------ setup: sources + start

function SourceDock({
  settings,
  usesCamera,
  usesScreen,
  cams,
  mics,
  micPreview,
  canStart,
  onUpdate,
  onStart,
}: {
  settings: Settings;
  usesCamera: boolean;
  usesScreen: boolean;
  cams: MediaDeviceInfo[];
  mics: MediaDeviceInfo[];
  micPreview: MediaStream | null;
  canStart: boolean;
  onUpdate: (patch: Partial<Settings>) => void;
  onStart: () => void;
}) {
  const t = useT();
  return (
    <div className="card space-y-4 p-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {usesCamera && (
          <SourceTile icon={<CameraIcon />} title={t("src.camera")}>
            <select
              className="select"
              aria-label={t("src.camera")}
              value={settings.cameraDeviceId}
              onChange={(e) => onUpdate({ cameraDeviceId: e.target.value })}
            >
              <option value="">{t("src.defaultCamera")}</option>
              {cams.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `${t("src.camera")} ${i + 1}`}
                </option>
              ))}
            </select>
          </SourceTile>
        )}
        <SourceTile
          icon={settings.mic ? <MicIcon /> : <MuteIcon />}
          title={t("src.mic")}
          on={settings.mic}
          onToggle={(mic) => onUpdate({ mic })}
        >
          {settings.mic ? (
            <div className="space-y-2">
              <select
                className="select"
                aria-label={t("src.mic")}
                value={settings.micDeviceId}
                onChange={(e) => onUpdate({ micDeviceId: e.target.value })}
              >
                <option value="">{t("src.defaultMic")}</option>
                {mics.map((d, i) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `${t("src.mic")} ${i + 1}`}
                  </option>
                ))}
              </select>
              <MicMeter stream={micPreview} />
            </div>
          ) : (
            <p className="py-2 text-xs text-muted">{t("src.micOff")}</p>
          )}
        </SourceTile>
        {usesScreen && (
          <SourceTile
            icon={<SpeakerIcon />}
            title={t("src.system")}
            on={settings.systemAudio}
            onToggle={(systemAudio) => onUpdate({ systemAudio })}
          >
            <p className="py-1 text-xs text-muted">{settings.systemAudio ? t("src.systemHint") : t("src.systemOff")}</p>
          </SourceTile>
        )}
      </div>

      <div className="flex flex-col items-stretch gap-3 border-t border-line pt-4 sm:flex-row sm:items-center">
        <button className="btn btn-primary px-6 py-3 text-base" onClick={onStart} disabled={!canStart}>
          <span className="h-3 w-3 rounded-full bg-white" />
          {t("rec.start")}
        </button>
        <p className="text-sm text-muted">
          {usesScreen ? t("rec.startHintScreen") : t("rec.startHintCamera")}
          {settings.countdown > 0 && ` ${t("rec.countdownHint", { n: settings.countdown })}`}
        </p>
      </div>
    </div>
  );
}

function SourceTile({
  icon,
  title,
  on,
  onToggle,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  /** When given, the tile has an on/off switch. */
  on?: boolean;
  onToggle?: (v: boolean) => void;
  children: React.ReactNode;
}) {
  const off = on === false;
  return (
    <div className={`rounded-xl border border-line p-3 transition ${off ? "bg-transparent" : "bg-white/[0.03]"}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className={`flex items-center gap-2 text-sm font-medium ${off ? "text-muted" : "text-gray-100"}`}>
          {icon}
          {title}
        </span>
        {onToggle && (
          <button
            type="button"
            role="switch"
            aria-checked={!!on}
            aria-label={title}
            onClick={() => onToggle(!on)}
            className={`relative h-5 w-9 shrink-0 rounded-full transition ${on ? "bg-brand" : "bg-white/15"}`}
          >
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? "left-4.5" : "left-0.5"}`} />
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

// ------------------------------------------------------------------ overlays

function OverlaySettings({
  settings,
  updateDecorations,
  onPickLogo,
}: {
  settings: Settings;
  updateDecorations: ReturnType<typeof useSettings>["updateDecorations"];
  onPickLogo: (f: File | undefined) => void;
}) {
  const t = useT();
  const d = settings.decorations;
  return (
    <>
      <p className="text-xs text-muted">{t("ov.note")}</p>
      <Group>
        <Toggle
          label={t("ov.title")}
          icon={<TypeIcon />}
          hint={t("ov.titleHint")}
          checked={d.title.enabled}
          onChange={(enabled) => updateDecorations({ title: { enabled } })}
        />
        {d.title.enabled && (
          <>
            <input
              className="select khmer"
              placeholder={t("ov.titlePh")}
              aria-label={t("ov.title")}
              maxLength={80}
              value={d.title.text}
              onChange={(e) => updateDecorations({ title: { text: e.target.value } })}
            />
            <input
              className="select khmer"
              placeholder={t("ov.subtitlePh")}
              aria-label={t("ov.subtitlePh")}
              maxLength={120}
              value={d.title.subtitle}
              onChange={(e) => updateDecorations({ title: { subtitle: e.target.value } })}
            />
            <Segmented
              value={d.title.position}
              label={t("ov.position")}
              onChange={(position) => updateDecorations({ title: { position } })}
              options={[
                { value: "bottom-left", label: t("ov.bottom") },
                { value: "bottom-center", label: t("ov.center") },
                { value: "top-left", label: t("ov.top") },
              ]}
            />
          </>
        )}
      </Group>
      <Group>
        <Toggle
          label={t("ov.logo")}
          hint={t("ov.logoHint")}
          checked={d.logo.enabled}
          disabled={!d.logo.src}
          onChange={(enabled) => updateDecorations({ logo: { enabled } })}
        />
        <div className="flex items-center gap-2">
          {d.logo.src && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={d.logo.src}
              alt={t("ov.logoPreview")}
              className="h-10 w-10 rounded border border-line bg-white/5 object-contain"
            />
          )}
          <label className="btn btn-secondary cursor-pointer py-1.5 text-xs">
            {d.logo.src ? t("ov.changeImage") : t("ov.chooseImage")}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="sr-only"
              onChange={(e) => {
                onPickLogo(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          {d.logo.src && (
            <button className="btn btn-ghost py-1.5 text-xs" onClick={() => updateDecorations({ logo: { src: "", enabled: false } })}>
              {t("common.remove")}
            </button>
          )}
        </div>
        {d.logo.enabled && d.logo.src && (
          <>
            <Row label={t("ov.corner")}>
              <select
                className="select"
                value={d.logo.corner}
                onChange={(e) => updateDecorations({ logo: { corner: e.target.value as Settings["decorations"]["logo"]["corner"] } })}
              >
                <option value="top-right">{t("ov.topRight")}</option>
                <option value="top-left">{t("ov.topLeft")}</option>
                <option value="bottom-right">{t("ov.bottomRight")}</option>
                <option value="bottom-left">{t("ov.bottomLeft")}</option>
              </select>
            </Row>
            <Row label={t("cam.size")}>
              <Segmented
                value={d.logo.size}
                label={t("cam.size")}
                onChange={(size) => updateDecorations({ logo: { size } })}
                options={[
                  { value: 0.08, label: "S" },
                  { value: 0.12, label: "M" },
                  { value: 0.18, label: "L" },
                ]}
              />
            </Row>
            <Row label={t("ov.opacity")}>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={d.logo.opacity}
                onChange={(e) => updateDecorations({ logo: { opacity: Number(e.target.value) } })}
                className="w-full accent-[var(--color-brand)]"
                aria-label={t("ov.opacity")}
              />
            </Row>
          </>
        )}
      </Group>
      <Group>
        <Field label={t("ov.privacyText")} htmlFor="brb-text">
          <div className="flex items-center gap-2">
            <EyeOffIcon className="h-4 w-4 text-muted" />
            <input
              id="brb-text"
              className="select khmer"
              maxLength={60}
              placeholder={t("brb.default")}
              value={d.brbText}
              onChange={(e) => updateDecorations({ brbText: e.target.value })}
            />
          </div>
        </Field>
        <p className="text-xs text-muted">{t("ov.privacyHint")}</p>
      </Group>
    </>
  );
}

// ------------------------------------------------------------------ mode picker

function ModePicker({
  value,
  disabled,
  screenSupported,
  onChange,
}: {
  value: Mode;
  disabled: boolean;
  screenSupported: boolean;
  onChange: (m: Mode) => void;
}) {
  const t = useT();
  const modes: { value: Mode; label: string; hint: string; icon: React.ReactNode }[] = [
    { value: "screen", label: t("mode.screen"), hint: t("mode.screenHint"), icon: <MonitorIcon className="h-5 w-5" /> },
    {
      value: "screen_camera",
      label: t("mode.both"),
      hint: t("mode.bothHint"),
      icon: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M8 20h8M12 16v4" />
          <circle cx="16.5" cy="11.5" r="2.5" fill="currentColor" stroke="none" />
        </svg>
      ),
    },
    { value: "camera", label: t("mode.camera"), hint: t("mode.cameraHint"), icon: <CameraIcon className="h-5 w-5" /> },
  ];
  return (
    <div role="radiogroup" aria-label={t("mode.label")} className="grid grid-cols-3 gap-2">
      {modes.map((m) => {
        const selected = m.value === value;
        const off = disabled || (m.value !== "camera" && !screenSupported);
        return (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={off && !selected}
            onClick={() => onChange(m.value)}
            className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-center transition sm:flex-row sm:gap-3 sm:px-4 sm:py-3 sm:text-left disabled:cursor-not-allowed disabled:opacity-40 ${
              selected
                ? "border-brand/70 bg-brand/10 text-white ring-1 ring-brand/40"
                : "border-line bg-surface text-muted hover:border-white/25 hover:text-gray-200"
            }`}
          >
            <span className={selected ? "text-brand" : ""}>{m.icon}</span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-semibold sm:text-sm">{m.label}</span>
              <span className="hidden truncate text-xs text-muted md:block">{m.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ stage

interface PenHandlers {
  tool: PenTool;
  begin: (x: number, y: number) => void;
  move: (x: number, y: number) => void;
  end: () => void;
  hover: (x: number, y: number) => void;
  leave: () => void;
  click: (x: number, y: number) => void;
}

function Stage({
  phase,
  settings,
  camPreview,
  liveStream,
  aspect,
  countdown,
  onMoveCamera,
  pen,
}: {
  phase: Phase;
  settings: Settings;
  camPreview: MediaStream | null;
  liveStream: MediaStream | null;
  aspect: number;
  countdown: number;
  onMoveCamera: (x: number, y: number) => void;
  /** When set, the stage becomes a drawing / pointing surface. */
  pen: PenHandlers | null;
}) {
  const t = useT();
  const o = settings.overlay;
  const showBubble = settings.mode === "screen_camera" && o.visible && phase !== "review";
  return (
    <div
      className="relative mx-auto w-full overflow-hidden rounded-2xl border border-line bg-black shadow-2xl shadow-black/40"
      style={{ aspectRatio: String(aspect), maxWidth: `calc(68vh * ${aspect})` }}
    >
      {liveStream ? (
        // The camera is already drawn into the live stream; the bubble below is an invisible drag handle.
        <LiveVideo stream={liveStream} className="h-full w-full" />
      ) : settings.mode === "camera" ? (
        camPreview ? (
          <LiveVideo stream={camPreview} mirror={o.mirror} fit="cover" className="h-full w-full" />
        ) : (
          <Placeholder text={t("stage.waitingCamera")} />
        )
      ) : (
        <Placeholder
          text={phase === "preparing" ? t("stage.choose") : t("stage.screenHere")}
          sub={phase === "setup" ? t("stage.screenSub") : undefined}
          screen
        />
      )}

      {showBubble && (liveStream || camPreview) && (
        <CameraBubble overlay={o} stream={liveStream ? null : camPreview} onMove={onMoveCamera} />
      )}

      {pen && <PenLayer pen={pen} />}

      {phase === "countdown" && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/60">
          <span key={countdown} className="animate-pop text-8xl font-bold text-white drop-shadow-lg">
            {countdown}
          </span>
        </div>
      )}
      {phase === "paused" && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/50">
          <span className="rounded-full bg-black/70 px-4 py-2 text-sm font-medium">{t("live.paused")}</span>
        </div>
      )}
      {phase === "recording" && (
        <span className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 text-xs font-semibold">
          <span className="h-2 w-2 animate-pulse rounded-full bg-brand" /> REC
        </span>
      )}
    </div>
  );
}

function Placeholder({ text, sub, screen }: { text: string; sub?: string; screen?: boolean }) {
  return (
    <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_center,#1a1f2b_0%,#0b0c10_70%)]">
      <div className="max-w-sm px-6 text-center text-muted">
        <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl border border-line bg-white/[0.03]">
          {screen ? <MonitorIcon className="h-7 w-7" /> : <CameraIcon className="h-7 w-7" />}
        </div>
        <p className="text-sm font-medium text-gray-300">{text}</p>
        {sub && <p className="mt-1 text-xs">{sub}</p>}
      </div>
    </div>
  );
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/**
 * Camera bubble that can be dragged anywhere on the stage.
 * - Setup: shows the camera preview.
 * - Recording: the camera is already composited into the video, so this is a transparent
 *   handle at exactly the same spot (same maths as the canvas compositor).
 */
function CameraBubble({
  overlay: o,
  stream,
  onMove,
}: {
  overlay: OverlayOptions;
  stream: MediaStream | null;
  onMove: (x: number, y: number) => void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const grab = useRef<{ dx: number; dy: number } | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [dragging, setDragging] = useState(false);

  // track the stage size so the bubble is clamped exactly like the recorded frame
  useEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent) return;
    const ro = new ResizeObserver(([entry]) => setBox({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(parent);
    return () => ro.disconnect();
  }, []);

  const bw = box.w * OVERLAY_SIZE[o.size];
  const bh = bw / overlayAspect(o.shape);
  const left = clamp(o.x * box.w - bw / 2, 0, box.w - bw);
  const top = clamp(o.y * box.h - bh / 2, 0, box.h - bh);

  const moveTo = (clientX: number, clientY: number) => {
    const parent = ref.current?.parentElement;
    if (!parent || !grab.current) return;
    const r = parent.getBoundingClientRect();
    const cx = clamp(clientX - r.left - grab.current.dx, bw / 2, r.width - bw / 2);
    const cy = clamp(clientY - r.top - grab.current.dy, bh / 2, r.height - bh / 2);
    onMove(cx / r.width, cy / r.height);
  };

  // arrow keys move the bubble too (keyboard access)
  const nudge = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    onMove(clamp(o.x + d[0], 0, 1), clamp(o.y + d[1], 0, 1));
  };

  const live = !stream;
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={t("cam.dragLabel")}
      aria-valuetext={`${Math.round(o.x * 100)}%, ${Math.round(o.y * 100)}%`}
      title={t("cam.dragTitle")}
      onKeyDown={nudge}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const b = e.currentTarget.getBoundingClientRect();
        grab.current = { dx: e.clientX - (b.left + b.width / 2), dy: e.clientY - (b.top + b.height / 2) };
        setDragging(true);
      }}
      onPointerMove={(e) => moveTo(e.clientX, e.clientY)}
      onPointerUp={() => {
        grab.current = null;
        setDragging(false);
      }}
      onPointerCancel={() => {
        grab.current = null;
        setDragging(false);
      }}
      className={`group absolute touch-none select-none overflow-hidden ${dragging ? "cursor-grabbing" : "cursor-grab"} ${
        live
          ? `border-2 border-dashed ${dragging ? "border-white/80" : "border-transparent hover:border-white/60"}`
          : `border-2 border-white/90 shadow-xl ${dragging ? "ring-4 ring-brand/50" : ""}`
      }`}
      style={{
        width: bw || `${OVERLAY_SIZE[o.size] * 100}%`,
        height: bh || undefined,
        aspectRatio: box.w ? undefined : String(overlayAspect(o.shape)),
        left,
        top,
        borderRadius: o.shape === "circle" ? "9999px" : o.shape === "rounded" ? "8%" : "0",
        visibility: box.w ? "visible" : "hidden",
      }}
    >
      {stream && <LiveVideo stream={stream} mirror={o.mirror} fit="cover" className="pointer-events-none h-full w-full" />}
      <span
        className={`pointer-events-none absolute inset-x-0 bottom-1 mx-auto flex w-fit items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] text-white transition ${
          dragging ? "opacity-0" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        <MoveIcon className="h-3 w-3" /> {t("cam.drag")}
      </span>
    </div>
  );
}

/**
 * Transparent layer over the live preview (0..1 coordinates).
 * Pen / highlighter: drag to draw. Laser / spotlight: follows the pointer; clicks make a ripple.
 */
function PenLayer({ pen }: { pen: PenHandlers }) {
  const down = useRef(false);
  const pointer = isPointerTool(pen.tool);
  const pos = (e: React.PointerEvent<HTMLDivElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)];
  };
  const finish = () => {
    if (!down.current) return;
    down.current = false;
    if (!pointer) pen.end();
  };
  return (
    <div
      className={`absolute inset-0 z-10 touch-none ${pointer ? "cursor-none" : "cursor-crosshair"}`}
      aria-hidden="true"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        down.current = true;
        if (pointer) pen.click(...pos(e));
        else pen.begin(...pos(e));
      }}
      onPointerMove={(e) => {
        if (pointer) pen.hover(...pos(e));
        else if (down.current) pen.move(...pos(e));
      }}
      onPointerLeave={() => pointer && pen.leave()}
      onPointerUp={finish}
      onPointerCancel={finish}
    />
  );
}

/** Downscale a picked image (keeps transparency) so it fits comfortably in settings storage. */
async function resizeImage(file: File, max: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, max / Math.max(img.naturalWidth || max, img.naturalHeight || max));
    const w = Math.max(1, Math.round((img.naturalWidth || max) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || max) * scale));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d")!.drawImage(img, 0, 0, w, h);
    return c.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}
