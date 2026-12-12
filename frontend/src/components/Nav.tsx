"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FolderIcon, RecordIcon } from "./icons";
import { SERVER_MODE } from "@/lib/api";
import { useLang, useT } from "@/lib/i18n";

export default function Nav() {
  const pathname = usePathname();
  const t = useT();
  const { lang, setLang } = useLang();
  // the share page is for viewers: no app navigation
  if (pathname.startsWith("/watch/")) return null;
  const links = [
    { href: "/", label: t("nav.record"), icon: <RecordIcon className="h-3 w-3" /> },
    { href: "/library", label: SERVER_MODE ? t("nav.library") : t("nav.drafts"), icon: <FolderIcon className="h-4 w-4" /> },
  ];
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ink/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-brand shadow-lg shadow-brand/30">
            <span className="h-2.5 w-2.5 rounded-full bg-white" />
          </span>
          <span className="hidden sm:inline">QuietCast</span>
        </Link>
        <nav className="flex gap-1" aria-label={t("nav.main")}>
          {links.map((l) => {
            const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm transition ${
                  active ? "bg-white/10 text-white" : "text-muted hover:bg-white/5 hover:text-white"
                }`}
              >
                <span className={active ? "text-brand" : ""}>{l.icon}</span>
                {l.label}
              </Link>
            );
          })}
        </nav>
        <div className="seg ml-auto" role="radiogroup" aria-label={t("nav.language")}>
          <button type="button" role="radio" aria-checked={lang === "en"} data-active={lang === "en"} onClick={() => setLang("en")}>
            EN
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={lang === "km"}
            data-active={lang === "km"}
            onClick={() => setLang("km")}
            className="khmer"
          >
            ខ្មែរ
          </button>
        </div>
      </div>
    </header>
  );
}
