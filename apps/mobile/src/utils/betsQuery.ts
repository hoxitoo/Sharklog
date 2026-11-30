import type { Bet, OddsFormat } from '@sharklog/core';
import { betBacksTeam, parseEventTeams, parseOdds, formatOddsAs, toYmd } from '@sharklog/core';
import { dayMonth } from './calendar';

/**
 * The advanced bet filter — everything the status and sort pickers do not cover.
 *
 * Fields are kept as the raw strings the user typed, not as parsed numbers and
 * dates: the filter screen has to render exactly what was entered when it
 * reopens, and a half-typed "1." must survive a keystroke without collapsing
 * to 1. Parsing happens once, here, at the moment the filter is applied.
 */
export interface BetsQuery {
  /** A sport as `sportKey` names it — '' for any. */
  sport: string;
  tournament: string;
  team: string;
  oddsFrom: string;
  oddsTo: string;
  dateFrom: string;
  dateTo: string;
}

export const EMPTY_BETS_QUERY: BetsQuery = {
  sport: '', tournament: '', team: '', oddsFrom: '', oddsTo: '', dateFrom: '', dateTo: '',
};

/**
 * The sport a bet is filed under in the filter — what the badge of a team in
 * the bet form says (request from a phone: CS2, Dota 2, Хоккей): an esports
 * bet's discipline, a sport the user named («Другое») by its own name, any
 * other its sport. An express is filed under its first event's sport — the
 * only one stored. Custom names compare without case.
 */
export function sportKey(b: Pick<Bet, 'sport' | 'discipline' | 'customSport'>): string {
  if (b.sport === 'esports') return b.discipline ? `esports:${b.discipline}` : 'esports';
  // An empty sport (an old desktop import, kept as stored) is «Другое», as the
  // backup repair reads it — '' is the filter's «any».
  if (!b.sport || b.sport === 'other') {
    const custom = b.customSport?.trim();
    return custom ? `other:${custom}` : 'other';
  }
  return b.sport;
}

/** The sports that occur in the bets, most bets first — the filter's chips. */
export function betsSports(bets: Bet[]): string[] {
  const seen = new Map<string, { key: string; count: number }>();
  for (const b of bets) {
    const key = sportKey(b);
    const id = key.toLowerCase();
    const hit = seen.get(id);
    if (hit) hit.count += 1;
    else seen.set(id, { key, count: 1 });
  }
  return [...seen.values()].sort((a, b) => b.count - a.count).map((s) => s.key);
}

/**
 * How many criteria actually filter — the badge on the filter button. An odds
 * bound that is not a price in the current format ("1.5" in American) or a
 * half-typed date filters nothing, so it is not counted.
 */
export function countBetsQuery(q: BetsQuery, format: OddsFormat = 'decimal'): number {
  return [
    q.sport !== '',
    q.tournament.trim() !== '',
    q.team.trim() !== '',
    oddsBound(q.oddsFrom, format) != null,
    oddsBound(q.oddsTo, format) != null,
    ymd(q.dateFrom) !== '',
    ymd(q.dateTo) !== '',
  ].filter(Boolean).length;
}

/** A comma is what the Russian numeric keyboard offers for a decimal point. */
function num(raw: string): number | null {
  const v = parseFloat(raw.trim().replace(',', '.'));
  return Number.isFinite(v) ? v : null;
}

/**
 * An odds bound in the user's format, as decimal (what bets store). Decimal
 * keeps the forgiving reading it always had; "+150" or "5/2" goes through
 * parseOdds. The bounds are compared as decimal (and swapped if reversed),
 * so in Malay, where the quote is not monotonic, a pair still means the range
 * between the two prices.
 */
function oddsBound(raw: string, format: OddsFormat): number | null {
  if (!raw.trim()) return null;
  return format === 'decimal' ? num(raw) : parseOdds(raw, format);
}

/** `YYYY-MM-DD` only. A half-typed date must not start hiding bets. */
function ymd(raw: string): string {
  const v = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
}

export function applyBetsQuery(bets: Bet[], q: BetsQuery, format: OddsFormat = 'decimal'): Bet[] {
  const tournament = q.tournament.trim().toLowerCase();
  const team = q.team.trim();

  // Bounds entered the wrong way round are a slip, not a request for an empty
  // list: "от 3 до 1" plainly means the range between 1 and 3.
  let lo = oddsBound(q.oddsFrom, format);
  let hi = oddsBound(q.oddsTo, format);
  if (lo != null && hi != null && lo > hi) [lo, hi] = [hi, lo];

  let from = ymd(q.dateFrom);
  let to = ymd(q.dateTo);
  if (from && to && from > to) [from, to] = [to, from];

  const sport = q.sport.toLowerCase();
  if (!sport && !tournament && !team && lo == null && hi == null && !from && !to) return bets;

  return bets.filter((b) => {
    if (sport && sportKey(b).toLowerCase() !== sport) return false;
    // Substring, because the tournament is typed from memory and the stored
    // name carries a season: "StarLadder" has to find "StarLadder StarSeries
    // Fall 26", which was the whole bug.
    if (tournament && !(b.tournament ?? '').toLowerCase().includes(tournament)) return false;
    if (team && !betBacksTeam(b, team, { partial: true })) return false;
    if (lo != null || hi != null) {
      // Compared as the card shows it: a 1.09 reads "-1111", and "from -1111"
      // (1.09001) must not exclude the very bet whose card says -1111. Decimal
      // too: a price typed as "-110" is stored as 1.909…, its card reads
      // "× 1.91", and "from 1.91" must keep it.
      const odds = parseOdds(formatOddsAs(b.odds, format), format) ?? b.odds;
      if (lo != null && odds < lo) return false;
      if (hi != null && odds > hi) return false;
    }
    // Dates are `YYYY-MM-DD`, so a string compare IS a date compare — and
    // unlike `new Date(...)` it cannot drift a day across a timezone.
    if (from && b.date < from) return false;
    if (to && b.date > to) return false;
    return true;
  });
}

/**
 * Every tournament and every team the user has actually entered, for the
 * search suggestions and the filter screen's chips.
 *
 * Suggesting from real data rather than a fixed list is the point: the reason
 * a search for a tournament came back empty is that nothing ever told the user
 * what the stored name looks like.
 */
export function betsVocabulary(bets: Bet[]): { tournaments: string[]; teams: string[] } {
  const tournaments = new Map<string, string>();
  const teams = new Map<string, string>();
  for (const b of bets) {
    const t = (b.tournament ?? '').trim();
    // Keyed on the lowercase form so one casing wins instead of both showing.
    if (t) tournaments.set(t.toLowerCase(), t);
    for (const name of parseEventTeams(b.event)) {
      const n = name.trim();
      if (n) teams.set(n.toLowerCase(), n);
    }
  }
  const byName = (a: string, b: string) => a.localeCompare(b);
  return {
    tournaments: [...tournaments.values()].sort(byName),
    teams: [...teams.values()].sort(byName),
  };
}

/** Case-insensitive `includes`, best (shortest) matches first, capped. */
export function suggest(pool: string[], input: string, limit: number): string[] {
  const q = input.trim().toLowerCase();
  if (!q) return [];
  return pool
    .filter((v) => {
      const lower = v.toLowerCase();
      // An exact hit is not a suggestion — the user has already typed it.
      return lower !== q && lower.includes(q);
    })
    .sort((a, b) => a.length - b.length)
    .slice(0, limit);
}

/**
 * `2026-09-01` → `01.09`, the same short form the date chip already uses — or
 * `01.09.25` when the year has to be said: a range across New Year, or a date
 * outside the current year. With the calendar's year buttons a range from
 * 01.11.2025 to 05.11.2026 is two taps away, and "01.11–05.11" read as four days.
 */
function short(ymdStr: string, withYear: boolean): string {
  return dayMonth(ymdStr, withYear ? 'yy' : 'none');
}

/**
 * One line naming what is filtered, for the chip above the list.
 *
 * A filter set on another screen and then forgotten is what turns a short list
 * into "my bets disappeared" — the count badge says how many criteria are on,
 * this says which, and the chip clears them.
 *
 * Symbols rather than words (`× ≥1.5`, `01.09 →`): the values are the point,
 * and a chip on one line has no room to spend on prose.
 */
export function describeBetsQuery(
  q: BetsQuery,
  format: OddsFormat = 'decimal',
  today: string = toYmd(new Date()),
  sportName: (key: string) => string = (key) => key,
): string | null {
  const parts: string[] = [];
  if (q.sport) parts.push(sportName(q.sport));
  if (q.tournament.trim()) parts.push(q.tournament.trim());
  if (q.team.trim()) parts.push(q.team.trim());

  // Only bounds that filter are named — as with dates below. Reversed bounds
  // are named the way applyBetsQuery reads them, swapped: a chip saying
  // "3–1.5" would describe a range the list is not showing.
  const lo = oddsBound(q.oddsFrom, format);
  const hi = oddsBound(q.oddsTo, format);
  let from = lo != null ? q.oddsFrom.trim() : '';
  let to = hi != null ? q.oddsTo.trim() : '';
  if (lo != null && hi != null && lo > hi) [from, to] = [to, from];
  // "×" is the decimal multiplier; a "+150" or a "5/2" stands on its own.
  const x = format === 'decimal' ? '× ' : '';
  if (from && to) parts.push(`${x}${from}–${to}`);
  else if (from) parts.push(`${x}≥${from}`);
  else if (to) parts.push(`${x}≤${to}`);

  // Only complete dates are filtered on, so only complete dates are named —
  // a chip reading "2026-0 →" would describe a filter that is not applied.
  let dFrom = ymd(q.dateFrom);
  let dTo = ymd(q.dateTo);
  if (dFrom && dTo && dFrom > dTo) [dFrom, dTo] = [dTo, dFrom];
  const year = today.slice(0, 4);
  const withYear = [dFrom, dTo].some((d) => d && d.slice(0, 4) !== year);
  if (dFrom && dTo) parts.push(`${short(dFrom, withYear)}–${short(dTo, withYear)}`);
  else if (dFrom) parts.push(`${short(dFrom, withYear)} →`);
  else if (dTo) parts.push(`→ ${short(dTo, withYear)}`);

  return parts.length > 0 ? parts.join(' · ') : null;
}
