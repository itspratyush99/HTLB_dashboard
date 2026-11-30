/**
 * The candidate's name picture for the welcome email, drawn on request (nothing is stored).
 * Public on purpose (mail apps load it without a login): the path ends in .png, which the login middleware
 * skips, and only links signed by this dashboard are drawn (see lib/mail/name-link.ts).
 */
import { nameFromImageFile } from "@/lib/mail/name-link";
import { renderNameImage } from "@/lib/mail/name-image";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const name = nameFromImageFile(file);
  if (!name) return new Response("Not found", { status: 404 });
  const img = await renderNameImage(name);
  return new Response(new Uint8Array(img.png), {
    headers: {
      "Content-Type": "image/png",
      // The same link always gives the same picture: let Gmail, browsers and Vercel's CDN keep it.
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
