"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type Caption,
  type LibraryIndex,
  type Recording,
  type SortOrder,
  captionsUrl,
  convertRecording,
  deleteRecording,
  fileUrl,
  getRecording,
  getTranscript,
  health,
  libraryIndex,
  listRecordings,
  thumbnailUrl,
  transcribeRecording,
  trimRecording,
  updateRecording,
  watchUrl,
} from "@/lib/api";
import { formatBytes, formatDate, formatDuration } from "@/lib/format";
import { type TFunction, useT } from "@/lib/i18n";
import SeekableVideo from "./SeekableVideo";
import {
  CaptionsIcon,
  CheckIcon,
  DownloadIcon,
  FolderIcon,
  GridIcon,
  InboxIcon,
  MoreIcon,
  PencilIcon,
  PlayIcon,
  RecordIcon,
  RefreshIcon,
  ScissorsIcon,
  SearchIcon,
  ShareIcon,
  TagIcon,
  TrashIcon,
  XIcon,
} from "./icons";
import { Alert, FolderInput, Modal, Spinner, TagInput } from "./ui";

const modeLabel = (mode: Recording["mode"], t: TFunction) =>
  mode === "screen" ? t("mode.screen") : mode === "camera" ? t("mode.camera") : t("mode.both");

/** A trimmed copy whose file is still being made (or failed to be made). */
const fileNotReady = (r: Recording) => r.size_bytes === 0 && r.convert_status !== "done";

/** null = all recordings, "" = not in a folder, otherwise a folder name. */
type FolderFilter = string | null;

export default function Library() {
  const t = useT();
  const [items, setItems] = useState<Recording[]>([]);
  const [index, setIndex] = useState<LibraryIndex | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [folder, setFolder] = useState<FolderFilter>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [sort, setSort] = useState<SortOrder>("newest");
  const [ffmpeg, setFfmpeg] = useState(false);
  const [transcriberOk, setTranscriberOk] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const refreshIndex = useCallback(() => {
    libraryIndex()
      .then(setIndex)
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      setItems(await listRecordings({ q: query || undefined, folder, tag, sort }));
      setError(null);
    } catch (e) {
      setError(e instanceof TypeError ? t("lib.offline") : (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [query, folder, tag, sort, t]);

  useEffect(() => {
    health()
      .then((h) => {
        setFfmpeg(h.ffmpeg);
        setTranscriberOk(h.transcriber.available);
      })
      .catch(() => {});
    refreshIndex();
  }, [refreshIndex]);

  useEffect(() => {
    const id = setTimeout(() => void load(), query ? 250 : 0);
    return () => clearTimeout(id);
  }, [load, query]);

  // refresh items whose MP4 / trim / subtitles are still being made
  useEffect(() => {
    const pending = items.filter((r) => r.convert_status === "processing" || r.transcript_status === "processing");
    if (!pending.length) return;
    const id = setInterval(async () => {
      const updated = await Promise.all(pending.map((r) => getRecording(r.id).catch(() => r)));
      setItems((prev) => prev.map((r) => updated.find((u) => u.id === r.id) ?? r));
    }, 2000);
    return () => clearInterval(id);
  }, [items]);

  const replace = (r: Recording) => {
    setItems((prev) => prev.map((x) => (x.id === r.id ? r : x)));
    refreshIndex();
  };
  const open = items.find((r) => r.id === openId) ?? null;
  const filtered = query || folder !== null || tag;

  const clearFilters = () => {
    setQuery("");
    setFolder(null);
    setTag(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("lib.title")}</h1>
          <p className="text-sm text-muted">{t("lib.count", { n: index?.total ?? items.length })}</p>
        </div>
        <Link href="/" className="btn btn-primary">
          <RecordIcon className="h-3 w-3" /> {t("lib.newRecording")}
        </Link>
      </div>

      <div className="grid gap-5 md:grid-cols-[220px_minmax(0,1fr)]">
        {/* Sidebar: folders and tags */}
        <nav className="min-w-0 space-y-3 md:sticky md:top-20 md:h-fit md:space-y-5" aria-label={t("lib.browse")}>
          {/* phones: compact scrollable rows; md+: a sidebar */}
          <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 md:mx-0 md:block md:space-y-0.5 md:overflow-visible md:p-0">
            <SideItem
              icon={<GridIcon />}
              label={t("lib.all")}
              count={index?.total}
              active={folder === null}
              onClick={() => setFolder(null)}
            />
            <SideItem
              icon={<InboxIcon />}
              label={t("lib.unfiled")}
              count={index?.unfiled}
              active={folder === ""}
              onClick={() => setFolder("")}
            />
          </ul>
          {!!index?.folders.length && (
            <div>
              <h2 className="mb-1.5 hidden px-2.5 text-xs font-semibold uppercase tracking-wider text-muted md:block">{t("lib.folders")}</h2>
              <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 md:mx-0 md:block md:space-y-0.5 md:overflow-visible md:p-0">
                {index.folders.map((f) => (
                  <SideItem
                    key={f.name}
                    icon={<FolderIcon />}
                    label={f.name}
                    count={f.count}
                    active={folder === f.name}
                    onClick={() => setFolder(f.name)}
                  />
                ))}
              </ul>
            </div>
          )}
          {!!index?.tags.length && (
            <div>
              <h2 className="mb-2 hidden px-2.5 text-xs font-semibold uppercase tracking-wider text-muted md:block">{t("org.tags")}</h2>
              <div className="flex flex-wrap gap-1.5 md:px-1.5">
                {index.tags.map((x) => (
                  <button
                    key={x.name}
                    type="button"
                    aria-pressed={tag === x.name}
                    onClick={() => setTag(tag === x.name ? null : x.name)}
                    className={`chip transition ${tag === x.name ? "bg-white text-black" : "hover:bg-white/15 hover:text-white"}`}
                  >
                    #{x.name} <span className="opacity-60">{x.count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {index && !index.folders.length && !index.tags.length && index.total > 0 && (
            <p className="hidden px-2.5 text-xs text-muted md:block">{t("lib.organizeHint")}</p>
          )}
        </nav>

        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">{t("lib.search")}</span>
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="search"
                className="select pl-9"
                placeholder={t("lib.search")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <select
              className="select w-auto"
              value={sort}
              aria-label={t("lib.sort")}
              onChange={(e) => setSort(e.target.value as SortOrder)}
            >
              <option value="newest">{t("sort.newest")}</option>
              <option value="oldest">{t("sort.oldest")}</option>
              <option value="longest">{t("sort.longest")}</option>
              <option value="largest">{t("sort.largest")}</option>
              <option value="title">{t("sort.title")}</option>
            </select>
          </div>

          {(folder !== null || tag) && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">{t("lib.showing")}</span>
              {folder !== null && (
                <FilterChip
                  icon={folder ? <FolderIcon className="h-3.5 w-3.5" /> : <InboxIcon className="h-3.5 w-3.5" />}
                  label={folder || t("lib.unfiled")}
                  onClear={() => setFolder(null)}
                  clearLabel={t("lib.clearFilter")}
                />
              )}
              {tag && (
                <FilterChip
                  icon={<TagIcon className="h-3.5 w-3.5" />}
                  label={`#${tag}`}
                  onClear={() => setTag(null)}
                  clearLabel={t("lib.clearFilter")}
                />
              )}
            </div>
          )}

          {error && <Alert>{error}</Alert>}

          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="card animate-pulse overflow-hidden">
                  <div className="aspect-video bg-white/[0.04]" />
                  <div className="space-y-2 p-3">
                    <div className="h-4 w-2/3 rounded bg-white/[0.06]" />
                    <div className="h-3 w-1/3 rounded bg-white/[0.04]" />
                  </div>
                </div>
              ))}
            </div>
          ) : items.length === 0 && !error ? (
            <div className="card grid place-items-center gap-3 px-6 py-14 text-center">
              <div className="grid h-14 w-14 place-items-center rounded-2xl border border-line bg-white/[0.03] text-muted">
                {filtered ? <SearchIcon className="h-6 w-6" /> : <RecordIcon className="h-5 w-5 text-brand" />}
              </div>
              <div>
                <p className="font-medium text-gray-200">{filtered ? t("lib.noMatch") : t("lib.empty")}</p>
                <p className="mt-1 text-sm text-muted">{filtered ? t("lib.noMatchHint") : t("lib.emptyHint")}</p>
              </div>
              {filtered ? (
                <button className="btn btn-secondary" onClick={clearFilters}>
                  {t("lib.clearAll")}
                </button>
              ) : (
                <Link href="/" className="btn btn-primary">
                  {t("lib.first")}
                </Link>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((r) => (
                <Card key={r.id} rec={r} onOpen={() => setOpenId(r.id)} onTag={setTag} onFolder={setFolder} />
              ))}
            </div>
          )}
        </div>
      </div>

      {open && (
        <RecordingModal
          rec={open}
          ffmpeg={ffmpeg}
          transcriberOk={transcriberOk}
          index={index}
          onClose={() => setOpenId(null)}
          onChange={replace}
          onCreated={(r) => {
            setItems((prev) => [r, ...prev]);
            refreshIndex();
          }}
          onDelete={(id) => {
            setItems((prev) => prev.filter((x) => x.id !== id));
            setOpenId(null);
            refreshIndex();
          }}
        />
      )}
    </div>
  );
}

function SideItem({
  icon,
  label,
  count,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  count?: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <li className="shrink-0 md:shrink">
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? "true" : undefined}
        className={`flex w-full items-center gap-2.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-left text-sm transition md:border-0 md:py-2 ${
          active ? "border-white/20 bg-white/10 text-white" : "border-line text-gray-300 hover:bg-white/5 hover:text-white"
        }`}
      >
        <span className={active ? "text-brand" : "text-muted"}>{icon}</span>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {count !== undefined && <span className="text-xs tabular-nums text-muted">{count}</span>}
      </button>
    </li>
  );
}

function FilterChip({
  icon,
  label,
  onClear,
  clearLabel,
}: {
  icon: React.ReactNode;
  label: string;
  onClear: () => void;
  clearLabel: string;
}) {
  return (
    <span className="chip gap-1.5 bg-white/10 py-1 pl-2.5 text-gray-100">
      {icon}
      {label}
      <button type="button" onClick={onClear} className="text-gray-400 hover:text-white" aria-label={`${clearLabel}: ${label}`}>
        <XIcon className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

function Card({
  rec,
  onOpen,
  onTag,
  onFolder,
}: {
  rec: Recording;
  onOpen: () => void;
  onTag: (tag: string) => void;
  onFolder: (folder: string) => void;
}) {
  const t = useT();
  const [thumbOk, setThumbOk] = useState(true);
  const status = fileNotReady(rec)
    ? rec.convert_status === "failed"
      ? t("card.trimFailed")
      : t("card.trimming")
    : rec.transcript_status === "processing"
      ? t("card.subtitling")
      : null;
  return (
    <article className="card group overflow-hidden transition hover:border-white/20">
      <button onClick={onOpen} className="block w-full text-left" aria-label={t("card.open", { title: rec.title })}>
        <div className="relative aspect-video bg-gradient-to-br from-[#151a24] to-ink">
          {thumbOk ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumbnailUrl(rec.id)}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover"
              onError={() => setThumbOk(false)}
            />
          ) : (
            <div className="absolute inset-0 grid place-items-center text-gray-600">
              <PlayIcon className="h-8 w-8" />
            </div>
          )}
          <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-xs">
            {formatDuration(rec.duration_sec)}
          </span>
          {rec.has_transcript && (
            <span className="absolute bottom-2 left-2 rounded-md bg-black/75 px-1.5 py-0.5 text-xs font-semibold" title={t("card.hasSubs")}>
              CC
            </span>
          )}
          {status && (
            <span className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md bg-black/75 px-2 py-0.5 text-xs">
              {rec.convert_status !== "failed" && <Spinner className="h-3 w-3" />}
              {status}
            </span>
          )}
          <div className="absolute inset-0 grid place-items-center bg-black/40 opacity-0 transition group-hover:opacity-100">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-white/90 pl-0.5 text-black">
              <PlayIcon className="h-5 w-5" />
            </span>
          </div>
        </div>
        <div className="px-3 pt-3">
          <p className="khmer truncate font-medium">{rec.title}</p>
          <p className="mt-0.5 text-xs text-muted">
            {formatDate(rec.created_at)} · {formatBytes(rec.size_bytes)}
          </p>
        </div>
      </button>
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 px-3 pb-3 pt-2">
        {rec.folder && (
          <button type="button" className="chip hover:bg-white/15 hover:text-white" onClick={() => onFolder(rec.folder)}>
            <FolderIcon className="h-3 w-3" /> {rec.folder}
          </button>
        )}
        {rec.tags.slice(0, 3).map((tag) => (
          <button key={tag} type="button" className="chip hover:bg-white/15 hover:text-white" onClick={() => onTag(tag)}>
            #{tag}
          </button>
        ))}
        {rec.tags.length > 3 && <span className="chip">+{rec.tags.length - 3}</span>}
      </div>
    </article>
  );
}

function RecordingModal({
  rec,
  ffmpeg,
  transcriberOk,
  index,
  onClose,
  onChange,
  onCreated,
  onDelete,
}: {
  rec: Recording;
  ffmpeg: boolean;
  transcriberOk: boolean;
  index: LibraryIndex | null;
  onClose: () => void;
  onChange: (r: Recording) => void;
  onCreated: (r: Recording) => void;
  onDelete: (id: string) => void;
}) {
  const t = useT();
  const [trimming, setTrimming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [title, setTitle] = useState(rec.title);
  const [editing, setEditing] = useState(false);
  const [folder, setFolder] = useState(rec.folder);
  const [tags, setTags] = useState(rec.tags);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [captions, setCaptions] = useState<Caption[] | null>(null);
  const [now, setNow] = useState(0);
  const [showSubs, setShowSubs] = useState(true);
  // cache-buster for the subtitles file: changes each time a (new) transcript becomes available
  const captionsVersion = useMemo(() => (rec.has_transcript ? Date.now().toString(36) : ""), [rec.has_transcript]);
  const orgDirty = folder.trim() !== rec.folder || tags.join(",") !== rec.tags.join(",");

  // load the transcript once it exists (and again after "Run again")
  useEffect(() => {
    if (!rec.has_transcript) {
      setCaptions(null);
      return;
    }
    let alive = true;
    getTranscript(rec.id)
      .then((x) => alive && setCaptions(x.captions))
      .catch(() => alive && setCaptions([]));
    return () => {
      alive = false;
    };
  }, [rec.id, rec.has_transcript, rec.transcript_status]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveTitle = () =>
    run(async () => {
      const v = title.trim();
      if (!v || v === rec.title) return setEditing(false);
      onChange(await updateRecording(rec.id, { title: v }));
      setEditing(false);
    });

  const saveOrg = () =>
    run(async () => {
      const r = await updateRecording(rec.id, { folder: folder.trim(), tags });
      onChange(r);
      setFolder(r.folder);
      setTags(r.tags);
    });

  const del = () => {
    if (!confirm(t("modal.deleteConfirm", { title: rec.title }))) return;
    void run(async () => {
      await deleteRecording(rec.id);
      onDelete(rec.id);
    });
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(watchUrl(rec.id));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setErr(watchUrl(rec.id));
    }
  };

  const convert = () => run(async () => onChange(await convertRecording(rec.id)));
  const transcribe = () => run(async () => onChange(await transcribeRecording(rec.id)));
  const seek = (s: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = s;
    void v.play().catch(() => {});
  };

  return (
    <Modal onClose={onClose} label={rec.title} className="max-w-5xl">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Left: video, trim and subtitles */}
        <div className="min-w-0">
          {fileNotReady(rec) ? (
            <div className="grid aspect-video w-full place-items-center bg-black text-sm text-muted">
              {rec.convert_status === "failed" ? (
                t("modal.trimFailed")
              ) : (
                <span className="flex items-center gap-2">
                  <Spinner /> {t("modal.trimming")}
                </span>
              )}
            </div>
          ) : (
            <SeekableVideo
              src={fileUrl(rec.id)}
              autoPlay
              className="aspect-video max-h-[62vh] w-full"
              videoRef={videoRef}
              onTime={setNow}
              subtitles={
                showSubs && rec.has_transcript
                  ? { src: captionsUrl(rec.id, "vtt", false, captionsVersion), label: "Khmer / English", srclang: "km" }
                  : null
              }
            />
          )}

          <div className="space-y-4 p-5">
            {err && <Alert onClose={() => setErr(null)}>{err}</Alert>}
            {notice && (
              <Alert tone="success" onClose={() => setNotice(null)}>
                {notice}
              </Alert>
            )}

            {trimming && (
              <TrimPanel
                duration={rec.duration_sec}
                videoRef={videoRef}
                busy={busy}
                onCancel={() => setTrimming(false)}
                onSave={(start, end) =>
                  run(async () => {
                    onCreated(await trimRecording(rec.id, start, end));
                    setTrimming(false);
                    setNotice(t("trim.saved", { d: formatDuration(end - start), title: rec.title }));
                  })
                }
              />
            )}

            {/* Speech to text / subtitles (Sota ASR Khmer) */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <CaptionsIcon /> {t("subs.title")}
                </h3>
                {rec.transcript_status === "processing" ? (
                  <span className="flex items-center gap-2 text-sm text-gray-300">
                    <Spinner className="h-3 w-3" /> {t("subs.working")}
                  </span>
                ) : (
                  <button
                    className="btn btn-secondary py-1.5 text-xs"
                    onClick={transcribe}
                    disabled={busy || !transcriberOk}
                    title={transcriberOk ? undefined : t("svc.off")}
                  >
                    {rec.has_transcript ? t("subs.again") : rec.transcript_status === "failed" ? t("subs.retry") : t("subs.make")}
                  </button>
                )}
                {rec.has_transcript && (
                  <>
                    <label className="flex cursor-pointer items-center gap-1.5 text-sm text-gray-300">
                      <input
                        type="checkbox"
                        className="accent-[var(--color-brand)]"
                        checked={showSubs}
                        onChange={(e) => setShowSubs(e.target.checked)}
                      />
                      {t("subs.show")}
                    </label>
                    <div className="ml-auto flex gap-1">
                      {(["srt", "vtt", "txt"] as const).map((f) => (
                        <a key={f} className="btn btn-ghost px-2 py-1 text-xs" href={captionsUrl(rec.id, f, true)}>
                          <DownloadIcon className="h-3.5 w-3.5" /> {f.toUpperCase()}
                        </a>
                      ))}
                    </div>
                  </>
                )}
              </div>
              {!transcriberOk && rec.transcript_status !== "processing" && !rec.has_transcript && (
                <p className="text-xs text-muted">{t("svc.off")}</p>
              )}
              {rec.transcript_status === "failed" && rec.transcript_error && (
                <p className="text-xs text-red-300">{t("subs.failed", { e: rec.transcript_error })}</p>
              )}
              {rec.has_transcript && captions && (
                <ol className="max-h-56 space-y-0.5 overflow-y-auto rounded-xl bg-white/[0.03] p-1.5">
                  {captions.length === 0 && <li className="p-2 text-xs text-muted">{t("subs.none")}</li>}
                  {captions.map((c, i) => {
                    const active = now >= c.start && now < c.end;
                    return (
                      <li key={i}>
                        <button
                          onClick={() => seek(c.start)}
                          className={`flex w-full gap-3 rounded-md px-2 py-1 text-left transition ${
                            active ? "bg-brand/15 text-white" : "text-gray-300 hover:bg-white/5"
                          }`}
                        >
                          <span className="shrink-0 font-mono text-xs leading-6 text-muted">{formatDuration(c.start)}</span>
                          <span className="khmer leading-6">{c.text}</span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>
        </div>

        {/* Right: details, share, organize */}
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
                      setTitle(rec.title);
                      setEditing(false);
                    }
                  }}
                />
                <div className="flex gap-2">
                  <button className="btn btn-primary py-1.5" onClick={saveTitle} disabled={busy}>
                    {t("common.save")}
                  </button>
                  <button
                    className="btn btn-ghost py-1.5"
                    onClick={() => {
                      setTitle(rec.title);
                      setEditing(false);
                    }}
                  >
                    {t("common.cancel")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="min-w-0 flex-1">
                <h2 className="khmer break-words text-lg font-semibold leading-snug">{rec.title}</h2>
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
            <Meta label={t("modal.date")} value={formatDate(rec.created_at)} wide />
            <Meta label={t("review.duration")} value={formatDuration(rec.duration_sec)} />
            <Meta label={t("review.size")} value={formatBytes(rec.size_bytes)} />
            <Meta label={t("review.resolution")} value={rec.width ? `${rec.width}×${rec.height}` : "—"} />
            <Meta label={t("modal.type")} value={modeLabel(rec.mode, t)} />
          </dl>

          {/* Share-ready MP4 + share link */}
          <div className="space-y-2">
            {rec.has_mp4 ? (
              <a className="btn btn-primary w-full" href={fileUrl(rec.id, { format: "mp4", download: true })} title={t("modal.mp4Title")}>
                <DownloadIcon /> {t("modal.downloadMp4")}
              </a>
            ) : rec.convert_status === "processing" ? (
              <button className="btn btn-secondary w-full" disabled>
                <Spinner className="h-3 w-3" /> {t("modal.preparingMp4")}
              </button>
            ) : (
              <button className="btn btn-secondary w-full" onClick={convert} disabled={busy || !ffmpeg || fileNotReady(rec)}>
                <RefreshIcon /> {rec.convert_status === "failed" ? t("modal.retryMp4") : t("modal.makeMp4")}
              </button>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button className="btn btn-secondary" onClick={() => void copyLink()} disabled={fileNotReady(rec)}>
                {copied ? <CheckIcon className="text-emerald-400" /> : <ShareIcon />}
                {copied ? t("share.copied") : t("share.copy")}
              </button>
              <button
                className="btn btn-secondary"
                onClick={() => {
                  setNotice(null);
                  setTrimming(true);
                }}
                disabled={!ffmpeg || trimming || fileNotReady(rec)}
                title={ffmpeg ? t("trim.title") : t("modal.noFfmpeg")}
              >
                <ScissorsIcon /> {t("trim.button")}
              </button>
            </div>
            <details className="group">
              <summary className="btn btn-ghost w-full cursor-pointer list-none justify-start text-xs text-muted [&::-webkit-details-marker]:hidden">
                <MoreIcon /> {t("modal.more")}
              </summary>
              <div className="mt-1 space-y-1">
                <a className="btn btn-ghost w-full justify-start" href={fileUrl(rec.id, { download: true })}>
                  <DownloadIcon /> {t("modal.original", { ext: rec.mime_type.split("/")[1]?.toUpperCase() ?? "" })}
                </a>
                <a className="btn btn-ghost w-full justify-start" href={`/watch/${rec.id}`} target="_blank" rel="noreferrer">
                  <PlayIcon /> {t("share.openPage")}
                </a>
                <button className="btn btn-danger w-full justify-start" onClick={del} disabled={busy}>
                  <TrashIcon /> {t("modal.delete")}
                </button>
              </div>
            </details>
          </div>

          {/* Organize */}
          <section className="space-y-3 border-t border-line pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">{t("org.title")}</h3>
            <div>
              <label className="label" htmlFor="modal-folder">
                {t("org.folder")}
              </label>
              <FolderInput
                id="modal-folder"
                value={folder}
                onChange={setFolder}
                folders={index?.folders.map((f) => f.name) ?? []}
                placeholder={t("org.folderPh")}
              />
            </div>
            <div>
              <span className="label">{t("org.tags")}</span>
              <TagInput
                value={tags}
                onChange={setTags}
                placeholder={t("org.tagsPh")}
                suggestions={index?.tags.map((x) => x.name) ?? []}
                removeLabel={(tag) => t("org.removeTag", { tag })}
              />
            </div>
            {orgDirty && (
              <div className="flex gap-2">
                <button className="btn btn-primary py-1.5" onClick={saveOrg} disabled={busy}>
                  {t("common.save")}
                </button>
                <button
                  className="btn btn-ghost py-1.5"
                  onClick={() => {
                    setFolder(rec.folder);
                    setTags(rec.tags);
                  }}
                >
                  {t("common.cancel")}
                </button>
              </div>
            )}
          </section>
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

// ------------------------------------------------------------------ trim

function TrimPanel({
  duration: known,
  videoRef,
  busy,
  onCancel,
  onSave,
}: {
  duration: number;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  busy: boolean;
  onCancel: () => void;
  onSave: (start: number, end: number) => void;
}) {
  const t = useT();
  const playerDuration = useCallback(() => {
    const d = videoRef.current?.duration;
    return d && Number.isFinite(d) ? d : 0;
  }, [videoRef]);
  const [duration, setDuration] = useState(() => known || playerDuration());
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(() => known || playerDuration());
  const stopAt = useRef<number | null>(null);

  // the player may learn the real duration after this panel opens
  useEffect(() => {
    if (duration) return;
    const id = setInterval(() => {
      const d = playerDuration();
      if (d) {
        setDuration(d);
        setEnd(d);
      }
    }, 500);
    return () => clearInterval(id);
  }, [duration, playerDuration]);

  // "Preview" stops playback at the end point
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      if (stopAt.current !== null && v.currentTime >= stopAt.current) {
        v.pause();
        stopAt.current = null;
      }
    };
    v.addEventListener("timeupdate", onTime);
    return () => v.removeEventListener("timeupdate", onTime);
  }, [videoRef]);

  const here = () => Math.round((videoRef.current?.currentTime ?? 0) * 10) / 10;
  const valid = duration > 0 && end - start >= 0.5;
  const pct = (x: number) => (duration ? `${(Math.min(Math.max(x, 0), duration) / duration) * 100}%` : "0%");
  const preview = () => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = start;
    stopAt.current = end;
    void v.play().catch(() => {});
  };

  const timeInput = (label: string, value: number, set: (v: number) => void, setHere: () => void) => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-14 text-xs font-medium text-muted">{label}</span>
      <input
        type="number"
        className="select w-24 py-1.5 font-mono"
        min={0}
        max={duration || undefined}
        step={0.1}
        value={Math.round(value * 10) / 10}
        onChange={(e) => set(Math.min(Math.max(Number(e.target.value) || 0, 0), duration || Infinity))}
        aria-label={t("trim.seconds", { label })}
      />
      <span className="font-mono text-xs text-muted">{formatDuration(value)}</span>
      <button className="btn btn-ghost px-2 py-1 text-xs" onClick={setHere}>
        {t("trim.useCurrent")}
      </button>
    </div>
  );

  return (
    <section className="space-y-3 rounded-xl border border-line bg-white/[0.03] p-4 text-sm">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 font-semibold">
          <ScissorsIcon /> {t("trim.title")}
        </h3>
        <span className="text-xs text-muted">
          {t("trim.keeps", { a: formatDuration(Math.max(0, end - start)), b: formatDuration(duration) })}
        </span>
      </div>
      <div className="relative h-2 rounded-full bg-white/10" aria-hidden="true">
        <div className="absolute inset-y-0 rounded-full bg-brand" style={{ left: pct(start), right: `calc(100% - ${pct(end)})` }} />
      </div>
      <p className="text-xs text-muted">{t("trim.help")}</p>
      {timeInput(t("trim.start"), start, setStart, () => setStart(Math.min(here(), end)))}
      {timeInput(t("trim.end"), end, setEnd, () => setEnd(Math.max(here(), start)))}
      {!valid && duration > 0 && <p className="text-xs text-amber-300">{t("trim.tooShort")}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary py-1.5" disabled={!valid || busy} onClick={() => onSave(start, end)}>
          {t("trim.save")}
        </button>
        <button className="btn btn-secondary py-1.5" disabled={!valid} onClick={preview}>
          <PlayIcon /> {t("trim.preview")}
        </button>
        <button className="btn btn-ghost py-1.5" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>
    </section>
  );
}

