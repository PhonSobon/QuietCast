import Drafts from "@/components/Drafts";
import Library from "@/components/Library";
import { SERVER_MODE } from "@/lib/api";

export const metadata = { title: SERVER_MODE ? "Library · QuietCast" : "Drafts · QuietCast" };

/** With a backend: the server library. Without (e.g. on Vercel): drafts kept in this browser. */
export default function LibraryPage() {
  return SERVER_MODE ? <Library /> : <Drafts />;
}
