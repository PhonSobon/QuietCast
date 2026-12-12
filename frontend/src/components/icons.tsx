import type { ReactNode, SVGProps } from "react";

/**
 * Small inline SVG icon set (24x24, stroke = currentColor).
 * Size with Tailwind (default h-4 w-4), colour follows the text colour.
 */
type IconProps = SVGProps<SVGSVGElement>;

function base(children: ReactNode, { className = "h-4 w-4", ...props }: IconProps, filled = false) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke={filled ? "none" : "currentColor"}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
      {...props}
    >
      {children}
    </svg>
  );
}

export const RecordIcon = (p: IconProps) => base(<circle cx="12" cy="12" r="7" />, p, true);

export const PlayIcon = (p: IconProps) => base(<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5Z" />, p, true);

export const PauseIcon = (p: IconProps) =>
  base(
    <>
      <rect x="6" y="4.5" width="4" height="15" rx="1" />
      <rect x="14" y="4.5" width="4" height="15" rx="1" />
    </>,
    p,
    true,
  );

export const StopIcon = (p: IconProps) => base(<rect x="5.5" y="5.5" width="13" height="13" rx="2" />, p, true);

export const SparklesIcon = (p: IconProps) =>
  base(
    <>
      <path d="M10 3.5 11.6 8.4 16.5 10 11.6 11.6 10 16.5 8.4 11.6 3.5 10 8.4 8.4Z" />
      <path d="M18 14v6M15 17h6" />
    </>,
    p,
  );

export const CaptionsIcon = (p: IconProps) =>
  base(
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M10.5 10.2a2.2 2.2 0 1 0 0 3.6M17 10.2a2.2 2.2 0 1 0 0 3.6" />
    </>,
    p,
  );

export const DownloadIcon = (p: IconProps) =>
  base(
    <>
      <path d="M12 4v11" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 20h14" />
    </>,
    p,
  );

export const UploadCloudIcon = (p: IconProps) =>
  base(
    <>
      <path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 10a4 4 0 0 1-1 7.9" />
      <path d="M12 12v8" />
      <path d="m8.5 15.5 3.5-3.5 3.5 3.5" />
    </>,
    p,
  );

export const LinkIcon = (p: IconProps) =>
  base(
    <>
      <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1" />
      <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />
    </>,
    p,
  );

export const PencilIcon = (p: IconProps) =>
  base(
    <>
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
      <path d="m14.5 5.5 3 3" />
    </>,
    p,
  );

export const TrashIcon = (p: IconProps) =>
  base(
    <>
      <path d="M4 7h16" />
      <path d="M9 7V4.5h6V7" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M10 11v5M14 11v5" />
    </>,
    p,
  );

export const XIcon = (p: IconProps) => base(<path d="M6 6l12 12M18 6 6 18" />, p);

export const RefreshIcon = (p: IconProps) =>
  base(
    <>
      <path d="M20 12a8 8 0 0 1-14.3 4.9" />
      <path d="M4 12a8 8 0 0 1 14.3-4.9" />
      <path d="M18.5 3v4.5H14M5.5 21v-4.5H10" />
    </>,
    p,
  );

export const ArrowRightIcon = (p: IconProps) =>
  base(
    <>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </>,
    p,
  );

export const MonitorIcon = (p: IconProps) =>
  base(
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>,
    p,
  );

export const CameraIcon = (p: IconProps) =>
  base(
    <>
      <rect x="2.5" y="6.5" width="13" height="11" rx="2" />
      <path d="m15.5 10.5 6-3.5v10l-6-3.5" />
    </>,
    p,
  );

export const MoveIcon = (p: IconProps) =>
  base(
    <>
      <path d="M12 3v18M3 12h18" />
      <path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
    </>,
    p,
  );

/** Small coloured status dot (inherits text colour), filled when on. */
export function StatusDot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-2 w-2 shrink-0 rounded-full border border-current ${on ? "bg-current" : ""}`}
    />
  );
}

export const PlusIcon = (p: IconProps) => base(<path d="M12 5v14M5 12h14" />, p);

export const MicIcon = (p: IconProps) =>
  base(
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </>,
    p,
  );

export const SpeakerIcon = (p: IconProps) =>
  base(
    <>
      <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
    </>,
    p,
  );

export const MuteIcon = (p: IconProps) =>
  base(
    <>
      <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />
      <path d="m16 9.5 5 5M21 9.5l-5 5" />
    </>,
    p,
  );

export const ScissorsIcon = (p: IconProps) =>
  base(
    <>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M8.1 8.1 20 20M8.1 15.9 20 4" />
    </>,
    p,
  );

export const PenIcon = (p: IconProps) =>
  base(
    <>
      <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" />
      <path d="M14.5 6.5l3 3" />
    </>,
    p,
  );

export const HighlighterIcon = (p: IconProps) =>
  base(
    <>
      <path d="m9 11-5 5v4h4l5-5" />
      <path d="m9 11 6-6 4 4-6 6z" />
      <path d="M3 21h8" />
    </>,
    p,
  );

export const UndoIcon = (p: IconProps) =>
  base(
    <>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </>,
    p,
  );

export const EyeOffIcon = (p: IconProps) =>
  base(
    <>
      <path d="M3 3l18 18" />
      <path d="M10.6 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7a13 13 0 0 1-3.2 4.3M6.4 6.4C4.3 7.8 2.7 9.9 2 12c1 2.5 5 7 10 7a9.8 9.8 0 0 0 5.6-1.6" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </>,
    p,
  );

export const TypeIcon = (p: IconProps) => base(<path d="M5 6V4h14v2M12 4v16M9 20h6" />, p);

export const FolderIcon = (p: IconProps) =>
  base(<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6l2 2.2h7.4A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5Z" />, p);

export const TagIcon = (p: IconProps) =>
  base(
    <>
      <path d="M3.5 12.1V4.5a1 1 0 0 1 1-1h7.6l8.4 8.4a1.4 1.4 0 0 1 0 2l-6.6 6.6a1.4 1.4 0 0 1-2 0Z" />
      <circle cx="8.3" cy="8.3" r="1.3" />
    </>,
    p,
  );

export const ShareIcon = (p: IconProps) =>
  base(
    <>
      <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" />
      <path d="M5 13v5.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V13" />
    </>,
    p,
  );

export const CopyIcon = (p: IconProps) =>
  base(
    <>
      <rect x="8.5" y="8.5" width="12" height="12" rx="2" />
      <path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3" />
    </>,
    p,
  );

export const CheckIcon = (p: IconProps) => base(<path d="m5 12.5 4.5 4.5L19 7.5" />, p);

export const LaserIcon = (p: IconProps) =>
  base(
    <>
      <circle cx="12" cy="12" r="3" fill="currentColor" />
      <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
    </>,
    p,
  );

export const SpotlightIcon = (p: IconProps) =>
  base(
    <>
      <circle cx="12" cy="12" r="8.5" strokeDasharray="2.5 2.5" />
      <circle cx="12" cy="12" r="4" />
    </>,
    p,
  );

export const KeyboardIcon = (p: IconProps) =>
  base(
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6.5 10h1M10.5 10h1M14.5 10h1M6.5 14h11" />
    </>,
    p,
  );

export const SettingsIcon = (p: IconProps) =>
  base(
    <>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </>,
    p,
  );

export const SearchIcon = (p: IconProps) =>
  base(
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>,
    p,
  );

export const MoreIcon = (p: IconProps) =>
  base(
    <>
      <circle cx="5.5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="18.5" cy="12" r="1.6" />
    </>,
    p,
    true,
  );

export const InboxIcon = (p: IconProps) =>
  base(
    <>
      <path d="M3.5 13.5 6 5.5h12l2.5 8v5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5Z" />
      <path d="M3.5 13.5h5l1.5 2.5h4l1.5-2.5h5" />
    </>,
    p,
  );

export const GridIcon = (p: IconProps) =>
  base(
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </>,
    p,
  );

export const RedoIcon = (p: IconProps) =>
  base(
    <>
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </>,
    p,
  );

/** Split at the playhead (a cut line between two clips). */
export const SplitIcon = (p: IconProps) =>
  base(
    <>
      <path d="M12 3v18" />
      <rect x="3" y="7" width="6" height="10" rx="1.5" />
      <rect x="15" y="7" width="6" height="10" rx="1.5" />
    </>,
    p,
  );

export const MinusIcon = (p: IconProps) => base(<path d="M5 12h14" />, p);
