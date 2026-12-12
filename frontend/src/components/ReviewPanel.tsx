"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { type LibraryIndex, type Recording, SERVER_MODE, libraryIndex, uploadRecording, watchUrl } from "@/lib/api";
import { saveDraft } from "@/lib/drafts";
import { makeThumbnail } from "@/lib/frames";
import { defaultTitle, downloadBlob, formatBytes, formatDuration, safeFilename } from "@/lib/format";
import { useT } from "@/lib/i18n";
import type { Mode, RecordingResult } from "@/lib/recorder";
import SeekableVideo from "./SeekableVideo";
import { ArrowRightIcon, CheckIcon, CopyIcon, DownloadIcon, FolderIcon, RecordIcon, UploadCloudIcon } from "./icons";
import { Alert, Field, FolderInput, Spinner, TagInput } from "./ui";

export type ReviewResult = RecordingResult & { url: string; mode: Mode };

type UploadState =
  | { status: "idle" }
  | { status: "uploading"; progress: number }
  | { status: "done"; recording: Recording | null }
  | { status: "error"; message: string };

export default function ReviewPanel({
  result,
  autoUpload,
  onSaved,
  onDone,
}: {
  result: ReviewResult;
  /** Save as soon as the recording stops (to the library, or as a draft in this browser) */
  autoUpload: boolean;
  onSaved: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const [title, setTitle] = useState(defaultTitle);
  const [folder, setFolder] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [index, setIndex] = useState<LibraryIndex | null>(null);
  const [upload, setUpload] = useState<UploadState>({ status: "idle" });
  const [downloaded, setDownloaded] = useState(false);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<(() => void) | null>(null);
  const autoStarted = useRef(false);

  const ext = result.mimeType.includes("mp4") ? "mp4" : "webm";
  const kept = downloaded || upload.status === "done";
  const locked = upload.status === "uploading" || upload.status === "done";

  // existing folders and tags, offered as suggestions
  useEffect(() => {
    if (!SERVER_MODE) return;
    libraryIndex()
      .then(setIndex)
      .catch(() => {});
  }, []);

  // browser-only version: keep the recording as a draft in this browser (nothing is uploaded)
  const saveLocal = useCallback(async () => {
    setUpload({ status: "uploading", progress: 0 });
    try {
      await saveDraft({
        title: title.trim() || t("review.untitled"),
        blob: result.blob,
        mimeType: result.mimeType,
        durationSec: result.durationSec,
        width: result.width ?? null,
        height: result.height ?? null,
        mode: result.mode,
        thumb: await makeThumbnail(result.blob),
      });
      setUpload({ status: "done", recording: null });
      onSaved();
    } catch (e) {
      setUpload({ status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }, [result, title, onSaved, t]);

  const save = useCallback(async () => {
    if (!SERVER_MODE) return saveLocal();
    setUpload({ status: "uploading", progress: 0 });
    const { promise, abort } = uploadRecording(
      result.blob,
      {
        title: title.trim() || t("review.untitled"),
        durationSec: result.durationSec,
        mode: result.mode,
        width: result.width,
        height: result.height,
        folder: folder.trim(),
        tags,
      },
      (progress) => setUpload({ status: "uploading", progress }),
    );
    abortRef.current = abort;
    try {
      const recording = await promise;
      setUpload({ status: "done", recording });
      onSaved();
    } catch (e) {
      setUpload({ status: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      abortRef.current = null;
    }
  }, [result, title, folder, tags, onSaved, t, saveLocal]);

  useEffect(() => {
    if (autoUpload && !autoStarted.current) {
      autoStarted.current = true;
      void save();
    }
  }, [autoUpload, save]);

  useEffect(() => () => abortRef.current?.(), []);

  const download = () => {
    downloadBlob(result.blob, `${safeFilename(title)}.${ext}`);
    setDownloaded(true);
    onSaved();
  };

  const discard = () => {
    if (!kept && !confirm(t("review.discardConfirm"))) return;
    abortRef.current?.();
    onDone();
  };

  const copyLink = async (id: string) => {
    try {
      await navigator.clipboard.writeText(watchUrl(id));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the link is also shown as text */
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("review.title")}</h1>
        <p className="text-sm text-muted">{t("review.subtitle")}</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-3">
          <div className="overflow-hidden rounded-2xl border border-line bg-black shadow-2xl shadow-black/40">
            <SeekableVideo src={result.url} className="aspect-video w-full" />
          </div>
          <dl className="flex flex-wrap gap-x-5 gap-y-1 px-1 text-sm text-muted">
            <Info label={t("review.duration")} value={formatDuration(result.durationSec)} />
            <Info label={t("review.size")} value={formatBytes(result.blob.size)} />
            <Info label={t("review.resolution")} value={result.width ? `${result.width}×${result.height}` : "—"} />
            <Info label={t("review.format")} value={ext.toUpperCase()} />
          </dl>
        </div>

        <aside className="card h-fit space-y-4 p-5">
          <Field label={t("review.name")} htmlFor="rec-title">
            <input
              id="rec-title"
              className="select khmer"
              value={title}
              maxLength={200}
              disabled={locked}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          {SERVER_MODE && (
            <>
          <Field label={t("org.folder")} htmlFor="rec-folder">
            <FolderInput
              id="rec-folder"
              value={folder}
              onChange={setFolder}
              folders={index?.folders.map((f) => f.name) ?? []}
              placeholder={t("org.folderPh")}
              disabled={locked}
            />
          </Field>
          <div>
            <span className="label">{t("org.tags")}</span>
            <TagInput
              value={tags}
              onChange={setTags}
              placeholder={t("org.tagsPh")}
              suggestions={index?.tags.map((x) => x.name) ?? []}
              removeLabel={(tag) => t("org.removeTag", { tag })}
              disabled={locked}
            />
          </div>
            </>
          )}

          <div className="space-y-2 border-t border-line pt-4">
            {(upload.status === "idle" || upload.status === "error") && (
              <>
                {upload.status === "error" && <Alert>{upload.message}</Alert>}
                <button className="btn btn-primary w-full py-2.5" onClick={save}>
                  {SERVER_MODE ? <UploadCloudIcon /> : <FolderIcon />}{" "}
                  {upload.status === "error" ? t("review.retry") : SERVER_MODE ? t("review.save") : t("review.saveDraft")}
                </button>
                {!SERVER_MODE && <p className="text-xs text-muted">{t("review.draftHint")}</p>}
              </>
            )}
            {upload.status === "uploading" && !SERVER_MODE && (
              <p className="flex items-center gap-2 text-sm text-muted">
                <Spinner className="h-3.5 w-3.5" /> {t("review.savingDraft")}
              </p>
            )}
            {upload.status === "uploading" && SERVER_MODE && (
              <div className="space-y-2 rounded-xl bg-white/[0.04] p-3">
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full bg-brand transition-[width]" style={{ width: `${Math.round(upload.progress * 100)}%` }} />
                </div>
                <div className="flex items-center justify-between text-xs text-muted">
                  <span>{t("review.uploading", { n: Math.round(upload.progress * 100) })}</span>
                  <button className="hover:text-white" onClick={() => abortRef.current?.()}>
                    {t("common.cancel")}
                  </button>
                </div>
              </div>
            )}
            {upload.status === "done" && !upload.recording && (
              <div className="space-y-2">
                <Alert tone="success">
                  <p className="font-medium">{t("review.draftSaved")}</p>
                </Alert>
                <Link href="/library" className="btn btn-secondary w-full">
                  {t("review.openDrafts")} <ArrowRightIcon className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}
            {upload.status === "done" && upload.recording && (
              <div className="space-y-2">
                <Alert tone="success">
                  <p className="font-medium">{t("review.saved")}</p>
                  <p className="text-xs opacity-80">
                    {upload.recording.convert_status === "processing" && t("review.makingMp4")}
                  </p>
                </Alert>
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn btn-secondary" onClick={() => void copyLink(upload.recording!.id)}>
                    {copied ? <CheckIcon className="text-emerald-400" /> : <CopyIcon />}
                    {copied ? t("share.copied") : t("share.copy")}
                  </button>
                  <Link href="/library" className="btn btn-secondary">
                    {t("review.openLibrary")} <ArrowRightIcon className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            )}
            <button className="btn btn-secondary w-full" onClick={download}>
              <DownloadIcon /> {downloaded ? t("review.downloadAgain") : t("review.download")}
            </button>
            {ext === "webm" && upload.status !== "done" && (
              <p className="text-xs text-amber-200/80">{SERVER_MODE ? t("review.webmNote") : t("review.webmNoteDraft")}</p>
            )}
          </div>

          <div className="flex gap-2 border-t border-line pt-4">
            <button className="btn btn-ghost flex-1" onClick={kept ? onDone : discard}>
              <RecordIcon className="h-3 w-3 text-brand" /> {t("review.new")}
            </button>
            {!kept && (
              <button className="btn btn-danger" onClick={discard}>
                {t("review.discard")}
              </button>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-1.5">
      <dt>{label}</dt>
      <dd className="font-medium tabular-nums text-gray-200">{value}</dd>
    </div>
  );
}
