import { ICON_CATALOG } from "./icons";

export interface EventLook { icon: string; color: string }

export const EVENT_COLOR = "#FF2D55";

const RULES: [string[], string, string][] = [
  [["birthday", "bday", "b-day", "urodzin", "imienin", "день народж", "днюх", "іменин", "др"], "birthday.cake.fill", "#FF9F0A"],
  [["wedding", "anniversary", "valentine", "ślub", "slub", "wesel", "rocznic", "walentyn", "весілл", "річниц", "валентин", "побачен"], "heart.fill", "#FF375F"],
  [["christmas", "xmas", "święt", "swiet", "wigili", "різдв", "ялинк"], "tree.fill", "#30D158"],
  [["new year", "nye", "sylwest", "новий рік", "новоріч"], "sparkles", "#FFD60A"],
  [["concert", "festival", "gig", "koncert", "festiwal", "концерт", "фестивал"], "music.note", "#BF5AF2"],
  [["theatre", "theater", "opera", "ballet", "cinema", "teatr", "балет", "театр", "опер", "кіно"], "theatermasks.fill", "#AF52DE"],
  [["ski", "skiing", "snowboard", "narty", "лиж", "сноуборд"], "figure.skiing.downhill", "#64D2FF"],
  [["camping", "tent", "kemping", "biwak", "кемпінг", "похід", "намет"], "tent.fill", "#34C759"],
  [["beach", "sea", "seaside", "plaż", "plaz", "morze", "море", "пляж"], "beach.umbrella.fill", "#FF9F0A"],
  [["mountain", "hike", "hiking", "trek", "góry", "gory", "tatry", "гори", "карпат"], "mountain.2.fill", "#30B0C7"],
  [["cruise", "sail", "sailing", "boat", "rejs", "żeglar", "круїз", "яхт"], "sailboat.fill", "#0A84FF"],
  [["marathon", "race", "maraton", "марафон", "забіг"], "figure.run", "#30D158"],
  [["graduation", "prom", "studniówk", "obron", "випускн"], "graduationcap.fill", "#5E5CE6"],
  [["baby", "shower", "chrzcin", "христин", "хрестин"], "stroller.fill", "#FF9F0A"],
  [["housewarming", "moving", "renovation", "remont", "przeprowadz", "parapet", "ремонт", "переїзд", "новосілл"], "house.fill", "#AF52DE"],
  [["dinner", "brunch", "restaurant", "kolacj", "obiad", "вечер", "ресторан"], "fork.knife", "#34C759"],
  [["cat", "cats", "kot", "koty", "kota", "кіт", "коти", "котик"], "cat.fill", "#FF9F0A"],
  [["dog", "dogs", "pies", "psa", "собак", "пес"], "dog.fill", "#A2845E"],
  [["conference", "business", "summit", "konferenc", "delegac", "конференц", "відрядж"], "briefcase.fill", "#8E8E93"],
  [["gift", "gifts", "present", "presents", "prezent", "подарун"], "gift.fill", "#FF375F"],
  [["party", "impreza", "вечірк", "туса"], "party.popper.fill", EVENT_COLOR],
  [["trip", "travel", "vacation", "holiday", "holidays", "tour", "podróż", "podroz", "wakacj", "urlop", "wyjazd", "wycieczk", "подорож", "відпустк", "поїздк", "мандр", "тур"], "airplane", "#0A84FF"],
];

const SHORT = 4;

const FALLBACK: EventLook[] = [
  { icon: "party.popper.fill", color: EVENT_COLOR },
  { icon: "balloon.2.fill", color: "#FF9F0A" },
  { icon: "sparkles", color: "#FFD60A" },
  { icon: "star.fill", color: "#5E5CE6" },
  { icon: "gift.fill", color: "#FF375F" },
  { icon: "camera.fill", color: "#30B0C7" },
  { icon: "ticket.fill", color: "#BF5AF2" },
  { icon: "sun.max.fill", color: "#FF9F0A" },
];

const KNOWN = new Set(ICON_CATALOG.map((i) => i.name));

function words(name: string): string[] {
  return name.toLocaleLowerCase().split(/[^\p{L}\p{N}-]+/u).filter(Boolean);
}

function matches(stem: string, text: string, list: string[]): boolean {
  if (stem.includes(" ")) return ` ${list.join(" ")} `.includes(` ${stem} `) || text.includes(stem);
  return stem.length < SHORT ? list.includes(stem) : list.some((w) => w.startsWith(stem));
}

export function guessEventIcon(name: string | null | undefined): EventLook | null {
  if (!name?.trim()) return null;
  const list = words(name);
  const text = list.join(" ");
  for (const [stems, icon, color] of RULES) if (stems.some((s) => matches(s, text, list))) return { icon, color };
  return null;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

export function eventIconColor(icon: string): string {
  return RULES.find((r) => r[1] === icon)?.[2] ?? FALLBACK.find((f) => f.icon === icon)?.color ?? EVENT_COLOR;
}

export function eventLook(b: { id: string; icon?: string | null }, name: string | null | undefined): EventLook {
  if (b.icon && KNOWN.has(b.icon)) return { icon: b.icon, color: eventIconColor(b.icon) };
  return guessEventIcon(name) ?? FALLBACK[hash(b.id) % FALLBACK.length]!;
}
