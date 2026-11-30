import type { TFunction } from 'i18next';
import type { Sport, BetType, Strategy, EsportsDiscipline } from '@sharklog/core';
import { ESPORTS_DISCIPLINES, BET_TYPES, PICK, TX_NOTE } from '@sharklog/core';

/*
 * Display names for the enums core keeps Russian labels for.
 *
 * `SPORTS`, `BET_TYPES` and `STRATEGIES` in core are Russian strings, and a
 * screen that printed them directly showed "Киберспорт · Фора" on an English
 * card — invisible to the hardcoded-Russian ratchet, because the Russian lives
 * in core, not in the screen. Screens go through these instead; the guard in
 * `__tests__/i18n.test.ts` keeps it that way.
 */

// An unknown value (an old or hand-edited bet: 'mma') shows as stored, not as the raw key «sports.mma».
export const sportLabel = (t: TFunction, s: Sport): string => t(`sports.${s}`, { defaultValue: String(s) });
export const betTypeLabel = (t: TFunction, b: BetType): string => t(`betTypes.${b}`);
export const strategyLabel = (t: TFunction, s: Strategy): string => t(`strategies.${s}`);

/**
 * Game titles are proper names and stay as they are; only "other" is words.
 * A value from an old backup or a hand-edited bet that names no game we know
 * shows as stored — it used to come out `undefined`, a blank name on the row
 * (and `toString` would have found a function on the prototype).
 */
export function disciplineLabel(t: TFunction, d: EsportsDiscipline | string): string {
  if (d === 'other_esports') return t('disciplines.other');
  return Object.prototype.hasOwnProperty.call(ESPORTS_DISCIPLINES, d)
    ? ESPORTS_DISCIPLINES[d as EsportsDiscipline]
    : d;
}

/**
 * What a team suggestion in the bet form is badged with: an esports team's
 * discipline (CS2, Dota 2), any other team's sport — ALWAYS, the form's own
 * sport too. Shown only when it differed from the form, «Трактор» on a hockey
 * form had no badge under «Navi · CS2» and read as a team of unknown sport
 * (report from a phone). Null only for a team whose sport the bets do not say
 * (a later leg of an accumulator — teamsFromBets).
 */
export function teamSportLabel(t: TFunction, team: { sport?: Sport; discipline?: EsportsDiscipline }): string | null {
  if (team.sport === undefined) return null;
  if (team.sport === 'esports' && team.discipline) return disciplineLabel(t, team.discipline);
  return sportLabel(t, team.sport);
}

/**
 * The name of a sport as the bets filter keys it (betsQuery `sportKey`):
 * «CS2», «Dota 2», «Хоккей», a sport the user named — by that name. An esports
 * bet whose game is «Другое» says it is esports, or it would read as the sport
 * «Другое».
 */
export function sportKeyLabel(t: TFunction, key: string): string {
  if (key.startsWith('esports:')) {
    const d = key.slice('esports:'.length);
    return d === 'other_esports' ? `${sportLabel(t, 'esports')} · ${disciplineLabel(t, d)}` : disciplineLabel(t, d);
  }
  if (key.startsWith('other:')) return key.slice('other:'.length);
  return sportLabel(t, key as Sport);
}

/** Stored pick token → its display key. Longest-first is not needed: no token is a prefix of another. */
const PICK_KEYS: Array<[string, string]> = [
  [PICK.HOME, 'picks.home'], [PICK.AWAY, 'picks.away'], [PICK.DRAW, 'picks.draw'],
  [PICK.HANDICAP_HOME, 'picks.handicapHome'], [PICK.HANDICAP_AWAY, 'picks.handicapAway'],
  [PICK.OVER, 'picks.over'], [PICK.UNDER, 'picks.under'],
  [PICK.YES, 'picks.yes'], [PICK.NO, 'picks.no'], [PICK.EXPRESS, 'picks.express'],
];

/**
 * A stored pick, as the current language should SHOW it.
 *
 * The stored value stays Russian (`PICK` in core explains why). Only known
 * tokens are swapped, and only as a whole word — "Ф2 (-6.5)" becomes
 * "H2 (-6.5)", while a team called "Пари НН" is left alone. An express keeps
 * its legs: each " / "-separated part is mapped on its own. A pick that is a
 * bet type's name (the form stores one when a type has no finer pick) is
 * shown under that type's translated name.
 */
export function pickLabel(t: TFunction, pick: string): string {
  return pick.split(' / ').map((part) => {
    for (const [token, key] of PICK_KEYS) {
      if (part === token) return t(key);
      if (part.startsWith(`${token} `)) return `${t(key)}${part.slice(token.length)}`;
    }
    const type = (Object.keys(BET_TYPES) as BetType[]).find((k) => BET_TYPES[k] === part);
    return type ? betTypeLabel(t, type) : part;
  }).join(' / ');
}

/**
 * A transaction note as the current language should show it. The two notes
 * the app writes by itself (`TX_NOTE`) are translated; anything the user typed
 * is shown exactly as typed.
 */
export function txNoteLabel(t: TFunction, note: string): string {
  if (note === TX_NOTE.ADJUSTMENT) return t('bankroll.noteAdjustment');
  if (note === TX_NOTE.INITIAL_DEPOSIT) return t('bankroll.noteInitialDeposit');
  return note;
}

/**
 * The event as the user reads it: an express stores each leg's own odds after
 * a `|` ("M80 vs NRG|1.10 / NaVi vs G2|1.85" — `readLegField` reads them back
 * when the bet is edited), and that is not for display. One function for the
 * card, the action wheel, the dashboard and the reminder text — there were four.
 */
export function displayEvent(event: string): string {
  return event.split(' / ').map((p) => p.split('|')[0] ?? p).join(' / ');
}
