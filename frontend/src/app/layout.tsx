import type { Metadata } from "next";
import Nav from "@/components/Nav";
import { LangProvider } from "@/lib/i18n";
import "./globals.css";

export const metadata: Metadata = {
  title: "QuietCast",
  description: "Record your screen, camera and microphone right from the browser.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // the language provider sets <html lang> on the client once the saved choice is read
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <LangProvider>
          <Nav />
          <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>
        </LangProvider>
      </body>
    </html>
  );
}
