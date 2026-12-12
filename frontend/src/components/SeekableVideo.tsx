"use client";

import { type RefObject, useEffect, useRef } from "react";

/**
 * Video player that works around browser-recorded WebM files having no duration
 * in their header (Chrome reports Infinity and the seek bar doesn't work).
 */
export default function SeekableVideo({
  src,
  className = "",
  autoPlay = false,
  poster,
  videoRef,
  onTime,
}: {
  src: string;
  className?: string;
  autoPlay?: boolean;
  poster?: string;
  videoRef?: RefObject<HTMLVideoElement | null>;
  onTime?: (seconds: number) => void;
}) {
  const own = useRef<HTMLVideoElement>(null);
  const ref = videoRef ?? own;

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const onMeta = () => {
      if (v.duration === Infinity || Number.isNaN(v.duration)) {
        const onTimeFix = () => {
          v.removeEventListener("timeupdate", onTimeFix);
          v.currentTime = 0;
        };
        v.addEventListener("timeupdate", onTimeFix);
        v.currentTime = 1e101; // forces the browser to scan for the real duration
      }
    };
    v.addEventListener("loadedmetadata", onMeta);
    return () => v.removeEventListener("loadedmetadata", onMeta);
  }, [src, ref]);

  return (
    <video
      ref={ref}
      src={src}
      poster={poster}
      controls
      autoPlay={autoPlay}
      playsInline
      preload="metadata"
      onTimeUpdate={onTime ? (e) => onTime(e.currentTarget.currentTime) : undefined}
      className={`bg-black ${className}`}
    />
  );
}
