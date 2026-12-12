"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Draft, deleteDraft, listDrafts, saveDraft, storageUse, updateDraft } from "@/lib/drafts";
import { type Stage, cancelFFmpeg, makeMp4 } from "@/lib/ffmpeg";
import { downloadBlob, formatBytes, formatDate, formatDuration, safeFilename } from "@/lib/format";
import { makeFilmstrip, makeThumbnail } from "@/lib/frames";
import { useT } from "@/lib/i18n";
import CutEditor, { type Segment } from "./CutEditor";
import SeekableVideo from "./SeekableVideo";
import { DownloadIcon, PencilIcon, PlayIcon, RecordIcon, ScissorsIcon, TrashIcon, XIcon } from "./icons";
import { Alert, Modal, Spinner } from "./ui";

/** An object URL for `blob`, revoked when it changes or the component goes away. */
function useObjectUrl(blob: Blob | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return setUrl(null);
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/**
 * Drafts: the library of the browser-only version (no server). Recordings live in this browser
 * (IndexedDB); cutting and MP4 conversion run in the browser with ffmpeg.wasm.
 */
export default function Drafts() {
  const t = useT();
  const [items, setItems] = useState<Draft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await listDrafts());
      setUsage(await storageUse());
    } catch (e) {
      setError((e as Error).message);
      setItems([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const open = items?.find((d) => d.id === openId) ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("drafts.title")}</h1>
          <p className="text-sm text-muted">
            {t("lib.count", { n: items?.length ?? 0 })}
            {usage && ` · ${t("drafts.usage", { used: formatBytes(usage.used), quota: formatBytes(usage.quota) })}`}
          </p>
        </div>
        <Link href="/" className="btn btn-primary">
          <RecordIcon className="h-3 w-3" /> {t("lib.newRecording")}
        </Link>
      </div>

      <Alert tone="info">{t("drafts.localOnly")}</Alert>
      {error && <Alert onClose={() => setError(null)}>{error}</Alert>}

      {items === null ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card animate-pulse overflow-hidden">
              <div className="aspect-video bg-white/[0.04]" />
              <div className="space-y-2 p-3">
                <div className="h-4 w-2/3 rounded bg-white/[0.06]" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="card grid place-items-center gap-3 px-6 py-14 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-2xl border border-line bg-white/[0.03] text-muted">
            <RecordIcon className="h-5 w-5 text-brand" />
          </div>
          <h2 className="font-semibold">{t("drafts.empty")}</h2>
          <p className="max-w-sm text-sm text-muted">{t("drafts.emptyHint")}</p>
          <Link href="/" className="btn btn-primary mt-1">
            <RecordIcon className="h-3 w-3" /> {t("lib.newRecording")}
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((d) => (
            <DraftCard key={d.id} draft={d} onOpen={() => setOpenId(d.id)} />
          ))}
        </div>
      )}

      {open && (
        <DraftModal
          key={open.id}
          draft={open}
          onClose={() => setOpenId(null)}
          onChange={(d) => setItems((prev) => prev?.map((x) => (x.id === d.id ? d : x)) ?? null)}
          onCreated={(d) => {
            setItems((prev) => [d, ...(prev ?? [])]);
            void storageUse().then(setUsage);
          }}
          onDelete={(id) => {
            setItems((prev) => prev?.filter((x) => x.id !== id) ?? null);
            setOpenId(null);
            void storageUse().then(setUsage);
          }}
        />
      )}
    </div>
  );
}

function DraftCard({ draft, onOpen }: { draft: Draft; onOpen: () => void }) {
  const t = useT();
  const thumb = useObjectUrl(draft.thumb);
  return (
    <article className="card group overflow-hidden transition hover:border-white/20">
      <button onClick={onOpen} className="block w-full text-left" aria-label={t("card.open", { title: draft.title })}>
        <div className="relative aspect-video bg-gradient-to-br from-[#151a24] to-ink">
          {thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumb} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="absolute inset-0 grid place-items-center text-gray-600">
              <PlayIcon className="h-8 w-8" />
            </div>
          )}
          <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-xs">
            {formatDuration(draft.durationSec)}
          </span>
        </div>
        <div className="space-y-0.5 p-3">
          <h3 className="khmer truncate font-medium">{draft.title}</h3>
          <p className="text-xs text-muted">
            {formatDate(draft.createdAt)} · {formatBytes(draft.blob.size)} · {draft.mimeType.includes("mp4") ? "MP4" : "WebM"}
          </p>
        </div>
      </button>
    </article>
  );
}

type Job = { label: string; stage: Stage; fraction: number | null };

function DraftModal({
  draft,
  onClose,
  onChange,
  onCreated,
  onDelete,
}: {
  draft: Draft;
  onClose: () => void;
  onChange: (d: Draft) => void;
  onCreated: (d: Draft) => void;
  onDelete: (id: string) => void;
}) {
  const t = useT();
  const src = useObjectUrl(draft.blob);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [cutting, setCutting] = useState(false);
  const [filmstrip, setFilmstrip] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<Draft | null>(null);
  const [title, setTitle] = useState(draft.title);
  const [editing, setEditing] = useState(false);
  const isMp4 = draft.mimeType.includes("mp4");

  // frames for the cut timeline, made once when the editor first opens
  useEffect(() => {
    if (!cutting || filmstrip || !src) return;
    let alive = true;
    void makeFilmstrip(src, draft.durationSec).then((x) => alive && setFilmstrip(x));
    return () => {
      alive = false;
    };
  }, [cutting, filmstrip, src, draft.durationSec]);

  // stop a running job when the dialog closes
  useEffect(() => () => cancelFFmpeg(), []);

  const run = async (label: string, segments: Segment[] | undefined, suffix: string | null) => {
    setErr(null);
    setMade(null);
    setJob({ label, stage: "loading", fraction: null });
    try {
      const mp4 = await makeMp4(draft.blob, {
        segments,
        durationSec: draft.durationSec,
        onProgress: (stage, fraction) => setJob({ label, stage, fraction }),
      });
      const kept = segments ? segments.reduce((s, x) => s + (x.end - x.start), 0) : draft.durationSec;
      if (suffix === null) {
        downloadBlob(mp4, `${safeFilename(draft.title)}.mp4`);
      } else {
        const d = await saveDraft({
          title: `${draft.title} (${suffix})`.slice(0, 200),
          blob: mp4,
          mimeType: "video/mp4",
          durationSec: Math.round(kept * 1000) / 1000,
          width: draft.width,
          height: draft.height,
          mode: draft.mode,
          thumb: await makeThumbnail(mp4),
        });
        onCreated(d);
        setMade(d);
        setCutting(false);
      }
    } catch (e) {
      const msg = (e as Error).message;
      if (msg !== "cancelled") setErr(msg);
    } finally {
      setJob(null);
    }
  };

  const saveTitle = async () => {
    const v = title.trim();
    if (v && v !== draft.title) onChange(await updateDraft({ ...draft, title: v }));
    setEditing(false);
  };

  const del = async () => {
    if (!confirm(t("modal.deleteConfirm", { title: draft.title }))) return;
    await deleteDraft(draft.id);
    onDelete(draft.id);
  };

  return (
    <Modal onClose={onClose} label={draft.title} className="max-w-5xl">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {src && <SeekableVideo src={src} autoPlay className="aspect-video max-h-[62vh] w-full" videoRef={videoRef} />}
          <div className="space-y-4 p-5">
            {err && <Alert onClose={() => setErr(null)}>{err}</Alert>}
            {made && (
              <Alert tone="success" onClose={() => setMade(null)}>
                <p>{t("drafts.cutSaved", { title: made.title, d: formatDuration(made.durationSec) })}</p>
                <button
                  className="btn btn-secondary mt-2 py-1.5 text-xs"
                  onClick={() => downloadBlob(made.blob, `${safeFilename(made.title)}.mp4`)}
                >
                  <DownloadIcon /> {t("drafts.downloadIt")}
                </button>
              </Alert>
            )}
            {job && (
              <div className="space-y-2 rounded-xl border border-line bg-white/[0.03] p-4 text-sm" role="status">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2">
                    <Spinner className="h-3.5 w-3.5" />
                    {job.stage === "loading" ? t("drafts.loadingTools") : job.label}
                  </span>
                  <button className="text-xs text-muted hover:text-white" onClick={() => cancelFFmpeg()}>
                    {t("common.cancel")}
                  </button>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full bg-brand transition-[width] ${job.fraction === null ? "w-1/3 animate-pulse" : ""}`}
                    style={job.fraction === null ? undefined : { width: `${Math.round(job.fraction * 100)}%` }}
                  />
                </div>
                <p className="text-xs text-muted">{t("drafts.workingHint")}</p>
              </div>
            )}
            {cutting && !job && (
              <CutEditor
                filmstrip={filmstrip}
                duration={draft.durationSec}
                videoRef={videoRef}
                busy={!!job}
                onCancel={() => setCutting(false)}
                onSave={(segments) => void run(t("drafts.cutting"), segments, "edited")}
              />
            )}
          </div>
        </div>

        <aside className="space-y-5 border-t border-line p-5 lg:border-l lg:border-t-0">
          <div className="flex items-start gap-2">
            {editing ? (
              <div className="flex-1 space-y-2">
                <input
                  className="select khmer"
                  value={title}
                  autoFocus
                  maxLength={200}
                  aria-label={t("review.name")}
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void saveTitle();
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      setTitle(draft.title);
                      setEditing(false);
                    }
                  }}
                />
                <div className="flex gap-2">
                  <button className="btn btn-primary py-1.5" onClick={() => void saveTitle()}>
                    {t("common.save")}
                  </button>
                  <button
                    className="btn btn-ghost py-1.5"
                    onClick={() => {
                      setTitle(draft.title);
                      setEditing(false);
                    }}
                  >
                    {t("common.cancel")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="min-w-0 flex-1">
                <h2 className="khmer break-words text-lg font-semibold leading-snug">{draft.title}</h2>
                <button
                  className="mt-1 inline-flex items-center gap-1 text-xs text-muted hover:text-white"
                  onClick={() => setEditing(true)}
                >
                  <PencilIcon className="h-3 w-3" /> {t("modal.rename")}
                </button>
              </div>
            )}
            <button className="btn btn-ghost btn-icon -mr-2 -mt-1" onClick={onClose} aria-label={t("common.close")}>
              <XIcon />
            </button>
          </div>

          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
            <Meta label={t("modal.date")} value={formatDate(draft.createdAt)} wide />
            <Meta label={t("review.duration")} value={formatDuration(draft.durationSec)} />
            <Meta label={t("review.size")} value={formatBytes(draft.blob.size)} />
            <Meta label={t("review.resolution")} value={draft.width ? `${draft.width}×${draft.height}` : "—"} />
            <Meta label={t("review.format")} value={isMp4 ? "MP4" : "WebM"} />
          </dl>

          <div className="space-y-2">
            <button
              className="btn btn-primary w-full"
              onClick={() =>
                isMp4
                  ? downloadBlob(draft.blob, `${safeFilename(draft.title)}.mp4`)
                  : void run(t("drafts.converting"), undefined, null)
              }
              disabled={!!job}
              title={t("modal.mp4Title")}
            >
              <DownloadIcon /> {t("modal.downloadMp4")}
            </button>
            <button className="btn btn-secondary w-full" onClick={() => setCutting(true)} disabled={cutting || !!job}>
              <ScissorsIcon /> {t("cut.button")}
            </button>
            {!isMp4 && (
              <button
                className="btn btn-ghost w-full justify-start"
                onClick={() => downloadBlob(draft.blob, `${safeFilename(draft.title)}.webm`)}
              >
                <DownloadIcon /> {t("modal.original", { ext: "WEBM" })}
              </button>
            )}
            <button className="btn btn-ghost w-full justify-start text-red-300 hover:text-red-200" onClick={() => void del()}>
              <TrashIcon /> {t("drafts.delete")}
            </button>
          </div>
        </aside>
      </div>
    </Modal>
  );
}

function Meta({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : ""}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="tabular-nums text-gray-200">{value}</dd>
    </div>
  );
}
