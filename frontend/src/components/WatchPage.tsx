"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { type Recording, captionsUrl, fileUrl, getRecording, watchUrl } from "@/lib/api";
import { formatDate, formatDuration } from "@/lib/format";
import { useT } from "@/lib/i18n";
import SeekableVideo from "./SeekableVideo";
import { CheckIcon, CopyIcon, DownloadIcon } from "./icons";
import { Alert, Spinner } from "./ui";

/** Viewer page for one recording: player, subtitles, download and copy link. No app controls. */
export default function WatchPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const [rec, setRec] = useState<Recording | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    getRecording(id)
      .then((r) => {
        if (!alive) return;
        setRec(r);
        document.title = `${r.title} · QuietCast`;
      })
      .catch((e) => alive && setError(e instanceof TypeError ? t("lib.offline") : t("watch.notFound")));
    return () => {
      alive = false;
    };
  }, [id, t]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(watchUrl(id));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked */
    }
  };

  const brand = (
    <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-gray-300 hover:text-white">
      <span className="grid h-6 w-6 place-items-center rounded-full bg-brand">
        <span className="h-2 w-2 rounded-full bg-white" />
      </span>
      QuietCast
    </Link>
  );

  if (error) {
    return (
      <div className="mx-auto mt-16 max-w-md space-y-4 text-center">
        {brand}
        <Alert>{error}</Alert>
      </div>
    );
  }
  if (!rec) {
    return (
      <div className="mt-24 flex justify-center text-muted">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  const ready = !(rec.size_bytes === 0 && rec.convert_status !== "done");
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {brand}
      <div className="overflow-hidden rounded-2xl border border-line bg-black shadow-2xl shadow-black/50">
        {ready ? (
          <SeekableVideo
            src={fileUrl(rec.id, rec.has_mp4 ? { format: "mp4" } : {})}
            className="aspect-video w-full"
            subtitles={rec.has_transcript ? { src: captionsUrl(rec.id, "vtt"), label: "Khmer / English", srclang: "km" } : null}
          />
        ) : (
          <div className="grid aspect-video place-items-center text-sm text-muted">
            <span className="flex items-center gap-2">
              <Spinner /> {t("watch.processing")}
            </span>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="khmer break-words text-xl font-semibold sm:text-2xl">{rec.title}</h1>
          <p className="mt-1 text-sm text-muted">
            {formatDate(rec.created_at)} · {formatDuration(rec.duration_sec)}
            {rec.has_transcript && ` · ${t("card.hasSubs")}`}
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-secondary" onClick={() => void copy()}>
            {copied ? <CheckIcon className="text-emerald-400" /> : <CopyIcon />}
            {copied ? t("share.copied") : t("share.copy")}
          </button>
          {ready && (
            <a className="btn btn-primary" href={fileUrl(rec.id, { format: rec.has_mp4 ? "mp4" : "original", download: true })}>
              <DownloadIcon /> {t("watch.download")}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
