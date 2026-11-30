/**
 * The candidate's name as a picture (server only), shown in the dark strip under the banner.
 *
 * Why a picture: mail apps recolour text in dark mode (Gmail on iPhone turned the white name black), but they
 * never recolour pictures. Drawn at 2x (1280px for the 640px email) in the same font, size, colour and left
 * edge as the banner's "Congratulations,", so it lines up exactly and looks the same in light and dark mode.
 */
import "server-only";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ImageResponse } from "next/og";

const FONTS = path.join(process.cwd(), "src", "lib", "mail", "assets", "fonts");
let fonts: { name: string; data: Buffer; weight: 700; style: "normal" }[] | null = null;
const getFonts = () =>
  (fonts ??= [
    { name: "Lora", data: readFileSync(path.join(FONTS, "lora-latin-700-normal.woff")), weight: 700, style: "normal" },
    { name: "Lora", data: readFileSync(path.join(FONTS, "lora-latin-ext-700-normal.woff")), weight: 700, style: "normal" },
    // Anything Lora lacks (e.g. Devanagari isn't in either font, but Cyrillic/Greek are in DejaVu).
    { name: "DejaVu", data: readFileSync(path.join(FONTS, "DejaVuSans-Bold.ttf")), weight: 700, style: "normal" },
  ]);

export const NAME_IMAGE_WIDTH = 1280; // 2x the 640px email
const SIDE = 88; // 6.875% of 1280, same as the banner's text
const BOTTOM = 48; // 24px in the email
const TOP = 4;
const MAX_FONT = 80; // 40px in the email, like the template's .name
const MIN_FONT = 56;
const AVG_CHAR = 0.56; // average Lora Bold glyph width in em (a little generous)

export interface NameImage {
  png: Buffer;
  width: number;
  height: number;
  /** Changes whenever the picture would look different. */
  hash: string;
}

/** Font size and number of lines for a name, so long names shrink first and only then wrap. */
export function nameLayout(text: string): { fontSize: number; lines: number } {
  const room = NAME_IMAGE_WIDTH - SIDE * 2;
  const widthAt = (size: number) => text.length * size * AVG_CHAR;
  const fit = Math.floor(room / (text.length * AVG_CHAR));
  if (fit >= MAX_FONT) return { fontSize: MAX_FONT, lines: 1 };
  if (fit >= MIN_FONT) return { fontSize: fit, lines: 1 };
  return { fontSize: MIN_FONT, lines: Math.min(3, Math.ceil(widthAt(MIN_FONT) / room)) };
}

export async function renderNameImage(fullName: string): Promise<NameImage> {
  const text = `${fullName.trim().replace(/\s+/g, " ")}.`;
  const { fontSize, lines } = nameLayout(text);
  const lineHeight = Math.round(fontSize * 1.12);
  const height = TOP + lines * lineHeight + BOTTOM;
  const res = new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "flex-start",
          backgroundColor: "#0F2B24",
          padding: `${TOP}px ${SIDE}px ${BOTTOM}px ${SIDE}px`,
          color: "#FFFFFF",
          fontFamily: "Lora, DejaVu",
          fontWeight: 700,
          fontSize,
          lineHeight: `${lineHeight}px`,
        }}
      >
        {text}
      </div>
    ),
    { width: NAME_IMAGE_WIDTH, height, fonts: getFonts() },
  );
  const png = Buffer.from(await res.arrayBuffer());
  const hash = createHash("sha256").update(`${text}|${fontSize}|${lines}|v1`).digest("hex").slice(0, 20);
  return { png, width: NAME_IMAGE_WIDTH, height, hash };
}
