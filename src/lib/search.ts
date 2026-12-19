/**
 * Search in the browser, the same way as the candidate lists (0022_find_people.sql, search_match):
 * • every word typed must appear somewhere, in any order ("Geetha Gundla" finds "Gundla Geetha");
 * • a mobile matches as digits, with or without +91, spaces or dashes;
 * • dots and other marks are ignored ("j harikrishna" finds "J.Harikrishna");
 * • a word of 4+ letters may be spelt a little differently ("Geeta" finds "Geetha").
 */

const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9@ ]/g, "");

/** Words of a search box (a number typed with spaces is one word). */
export function searchWords(q: string): string[] {
  const t = q.trim();
  if (!t) return [];
  if (/^[+0-9 ()-]+$/.test(t)) return [t.replace(/\D/g, "")];
  return t.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Letter-pairs overlap of a word against the closest word in the text, 0..1. */
function closeEnough(word: string, text: string): boolean {
  const pairs = (s: string) => {
    const out = new Set<string>();
    const p = ` ${s} `;
    for (let i = 0; i < p.length - 1; i++) out.add(p.slice(i, i + 2));
    return out;
  };
  const a = pairs(word);
  let best = 0;
  for (const w of text.split(/[^a-z]+/)) {
    if (!w || Math.abs(w.length - word.length) > 2) continue;
    const b = pairs(w);
    let same = 0;
    for (const x of a) if (b.has(x)) same++;
    best = Math.max(best, (2 * same) / (a.size + b.size));
    if (best >= 0.75) return true;
  }
  return false;
}

/** True when every word of q is found in at least one of the fields. Empty q matches everything. */
export function matchesSearch(fields: (string | null | undefined)[], q: string): boolean {
  const words = searchWords(q);
  if (!words.length) return true;
  const text = fields.filter(Boolean).join(" ").toLowerCase();
  const flat = letters(text);
  const digits = fields.filter(Boolean).join(" ").replace(/\D/g, "");
  return words.every((w) => {
    if (/^[+0-9-]+$/.test(w) && w.replace(/\D/g, "").length >= 3) return digits.includes(w.replace(/\D/g, "").slice(-10));
    if (text.includes(w)) return true;
    const bare = w.replace(/[^a-z0-9@]/g, "");
    if (bare && flat.includes(bare)) return true;
    return w.length >= 4 && /^[a-z]+$/.test(w) && closeEnough(w, text);
  });
}

/** Words of a name for matching people: letters only, initials dropped, sorted, no repeats. */
export function nameTokens(name: string | null | undefined): string[] {
  return [...new Set((name ?? "").toLowerCase().replace(/[^a-z]+/g, " ").split(" ").filter((t) => t.length >= 2))].sort();
}

/**
 * Probably the same person by name: the same words in any order ("Gundla Geetha" ~ "Geetha Gundla"),
 * or one name's words all inside the other's with at least two in common ("Amit Kumar" ~ "Amit Kumar
 * Sharma"). Only a hint: confirm with mobile or email.
 */
export function namesLikelySame(a: string | null | undefined, b: string | null | undefined): "same_words" | "part_of" | null {
  const x = nameTokens(a);
  const y = nameTokens(b);
  if (!x.length || !y.length) return null;
  if (x.length === y.length && x.every((t, i) => t === y[i])) return "same_words";
  const [small, big] = x.length <= y.length ? [x, y] : [y, x];
  if (small.length >= 2 && small.every((t) => big.includes(t))) return "part_of";
  return null;
}
