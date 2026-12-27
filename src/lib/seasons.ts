/**
 * Seasonal look (release "Amaltas"): small touches that follow the calendar on their own, so the
 * tracker feels fresh without anyone switching anything. Only decorations change (a badge on the
 * logo, a greeting under the name, a light string, a few falling or floating bits); colours, layout
 * and data never do. Anyone can switch it off from the profile menu.
 *
 * Indian festivals that follow the moon have their dates listed per year (FESTIVALS). Fixed-date days
 * (New Year, Republic Day, Independence Day, Christmas…) repeat every year by themselves. Outside a
 * festival the season of the year shows (winter, spring, summer, monsoon, autumn).
 * Add the next year's festival dates to FESTIVALS once a year (until then only the fixed days and the
 * seasons show, nothing breaks).
 */

export type Particles = "snow" | "confetti" | "petals" | "colors" | "rain" | "sparkles" | "leaves" | "kites" | "none";

export interface Season {
  id: string;
  name: string; // shown in the profile menu ("New Year theme")
  emoji: string; // badge on the logo and in the menu
  greetings: string[]; // one is picked per visit, so it changes a little every time
  particles: Particles;
  palette: string[]; // light bulbs and particles
  lights: boolean; // the light string along the top
  hat?: boolean; // Christmas: a Santa hat instead of the emoji badge
  festival: boolean; // a festival or a day (true) or just the season of the year (false)
}

const TRICOLOR = ["#ff9933", "#ffffff", "#138808", "#000080"];

/** Everything that can show. */
export const SEASONS: Record<string, Omit<Season, "id">> = {
  // Seasons of the year (India): the default between festivals.
  winter: { name: "Winter", emoji: "❄️", greetings: ["Stay warm!", "Winter mode on", "Chai weather ☕"], particles: "snow", palette: ["#b9c7d8"], lights: false, festival: false },
  spring: { name: "Spring", emoji: "🌸", greetings: ["Hello spring!", "Fresh start, fresh hires", "Spring is here 🌸"], particles: "petals", palette: ["#f9a8d4", "#fbcfe8", "#fde68a"], lights: false, festival: false },
  summer: { name: "Summer", emoji: "☀️", greetings: ["Stay cool!", "Summer mode ☀️", "Keep hydrated 💧"], particles: "none", palette: ["#fbbf24"], lights: false, festival: false },
  monsoon: { name: "Monsoon", emoji: "🌧️", greetings: ["Monsoon mode 🌧️", "Rainy days, steady hiring", "Chai & pakoda weather"], particles: "rain", palette: ["#93c5fd"], lights: false, festival: false },
  autumn: { name: "Autumn", emoji: "🍂", greetings: ["Hello autumn!", "Festive season ahead", "Cozy autumn 🍂"], particles: "leaves", palette: ["#d97706", "#b45309", "#f59e0b"], lights: false, festival: false },

  // Fixed-date days.
  newyear: { name: "New Year", emoji: "🎉", greetings: ["Happy New Year {year}!", "Hello {year} 🎉", "Cheers to {year}!"], particles: "confetti", palette: ["#c9a227", "#f5d76e", "#1f4d36", "#e5e7eb", "#ef4444"], lights: true, festival: true },
  republic: { name: "Republic Day", emoji: "🇮🇳", greetings: ["Happy Republic Day!", "Jai Hind 🇮🇳"], particles: "confetti", palette: TRICOLOR, lights: true, festival: true },
  independence: { name: "Independence Day", emoji: "🇮🇳", greetings: ["Happy Independence Day!", "Jai Hind 🇮🇳"], particles: "confetti", palette: TRICOLOR, lights: true, festival: true },
  christmas: { name: "Christmas", emoji: "🎄", greetings: ["Merry Christmas!", "Season's greetings 🎄"], particles: "snow", palette: ["#e53935", "#43a047", "#fbc02d", "#1e88e5"], lights: true, hat: true, festival: true },

  // Festivals that move every year (dates in FESTIVALS).
  sankranti: { name: "Makar Sankranti", emoji: "🪁", greetings: ["Happy Makar Sankranti!", "Happy Lohri & Pongal!", "Kites up 🪁"], particles: "kites", palette: ["#f59e0b", "#ef4444", "#3b82f6", "#10b981"], lights: false, festival: true },
  holi: { name: "Holi", emoji: "🎨", greetings: ["Happy Holi!", "Bura na mano, Holi hai! 🎨"], particles: "colors", palette: ["#ec4899", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7"], lights: false, festival: true },
  eid: { name: "Eid", emoji: "🌙", greetings: ["Eid Mubarak!", "Eid Mubarak 🌙"], particles: "sparkles", palette: ["#c9a227", "#f5d76e", "#1f4d36"], lights: true, festival: true },
  rakhi: { name: "Raksha Bandhan", emoji: "🪢", greetings: ["Happy Raksha Bandhan!", "Happy Rakhi!"], particles: "sparkles", palette: ["#f59e0b", "#ef4444", "#c9a227"], lights: false, festival: true },
  janmashtami: { name: "Janmashtami", emoji: "🦚", greetings: ["Happy Janmashtami!", "Jai Shri Krishna 🦚"], particles: "sparkles", palette: ["#1d4ed8", "#0d9488", "#fbbf24"], lights: false, festival: true },
  ganesh: { name: "Ganesh Chaturthi", emoji: "🌺", greetings: ["Ganpati Bappa Morya!", "Happy Ganesh Chaturthi!"], particles: "petals", palette: ["#f97316", "#facc15", "#ef4444"], lights: true, festival: true },
  onam: { name: "Onam", emoji: "🌼", greetings: ["Happy Onam!", "Onam Ashamsakal 🌼"], particles: "petals", palette: ["#facc15", "#f97316", "#fde68a"], lights: false, festival: true },
  navratri: { name: "Navratri", emoji: "🪔", greetings: ["Happy Navratri!", "Shubh Navratri 🪔"], particles: "sparkles", palette: ["#ef4444", "#f97316", "#facc15", "#22c55e", "#3b82f6", "#a855f7"], lights: true, festival: true },
  dussehra: { name: "Dussehra", emoji: "🏹", greetings: ["Happy Dussehra!", "Happy Vijayadashami!"], particles: "sparkles", palette: ["#f97316", "#facc15", "#ef4444"], lights: true, festival: true },
  diwali: { name: "Diwali", emoji: "🪔", greetings: ["Happy Diwali!", "Shubh Deepavali 🪔", "Happy Diwali, bright year ahead!"], particles: "sparkles", palette: ["#f59e0b", "#fbbf24", "#f97316", "#fde68a"], lights: true, festival: true },
  gurpurab: { name: "Guru Nanak Jayanti", emoji: "🙏", greetings: ["Happy Gurpurab!", "Happy Guru Nanak Jayanti!"], particles: "sparkles", palette: ["#f59e0b", "#fde68a"], lights: true, festival: true },
};

/** Moon-calendar festivals: [season id, first day, last day] (India time, both days included). */
export const FESTIVALS: Record<number, [string, string, string][]> = {
  2027: [
    ["sankranti", "2027-01-12", "2027-01-16"], // Lohri 13, Makar Sankranti / Pongal 14–15
    ["eid", "2027-03-09", "2027-03-11"], // Eid-ul-Fitr ~10 Mar (moon sighting)
    ["holi", "2027-03-20", "2027-03-23"], // Holika Dahan 21, Holi 22
    ["eid", "2027-05-16", "2027-05-18"], // Eid al-Adha ~17 May (moon sighting)
    ["rakhi", "2027-08-17", "2027-08-17"],
    ["janmashtami", "2027-08-24", "2027-08-25"],
    ["ganesh", "2027-09-03", "2027-09-06"], // Ganesh Chaturthi 4 Sep
    ["onam", "2027-09-11", "2027-09-12"], // Thiruvonam 12 Sep
    ["navratri", "2027-09-30", "2027-10-08"],
    ["dussehra", "2027-10-09", "2027-10-10"],
    ["diwali", "2027-10-26", "2027-11-01"], // Dhanteras 27, Diwali 29, Bhai Dooj ~31
    ["gurpurab", "2027-11-14", "2027-11-14"],
  ],
};

/** Every year, same dates: [season id, MM-DD first, MM-DD last]. New Year runs over the year end. */
const FIXED: [string, string, string][] = [
  ["christmas", "12-01", "12-26"],
  ["newyear", "12-27", "12-31"],
  ["newyear", "01-01", "01-07"],
  ["republic", "01-24", "01-27"],
  ["independence", "08-13", "08-16"],
];

/** Which month belongs to which season of the year (India). */
function yearSeason(month: number): string {
  if (month === 12 || month <= 2) return "winter";
  if (month <= 4) return "spring";
  if (month <= 6) return "summer";
  if (month <= 9) return "monsoon";
  return "autumn";
}

/** YYYY-MM-DD in India time. */
export function istDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The season that shows on a given day. Moon festivals win over fixed days, fixed days over the season. */
export function seasonFor(now: Date = new Date()): Season {
  const day = istDate(now);
  const [y, m] = day.split("-").map(Number);
  const md = day.slice(5);
  const pick = (id: string): Season => ({ id, ...SEASONS[id] });

  for (const [id, from, to] of FESTIVALS[y] ?? []) if (day >= from && day <= to) return pick(id);
  for (const [id, from, to] of FIXED) if (md >= from && md <= to) return pick(id);
  return pick(yearSeason(m));
}

/** The greeting with the year filled in (the New Year one in late December names the coming year). */
export function greetingFor(season: Season, index: number, now: Date = new Date()): string {
  const day = istDate(now);
  const year = Number(day.slice(0, 4)) + (day.slice(5, 7) === "12" ? 1 : 0);
  const list = season.greetings.length ? season.greetings : [season.name];
  return list[Math.abs(index) % list.length].replace("{year}", String(year));
}
