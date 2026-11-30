import React, { useEffect, useState, useMemo, useRef } from 'react';
import { SPACE, RADIUS, TOUCH, hitSlopFor } from '../../theme/layout';
import {
  View, ScrollView, TouchableOpacity, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { AppText as Text, AppTextInput as TextInput } from '../../components/AppText';
import type { TextInput as TextInputRef } from 'react-native';
import { sportGlyph, disciplineGlyph } from '../../components/icons/AppIcon';
import { useForm, Controller, type FieldErrors } from 'react-hook-form';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { Sport, BetType, Strategy, BetStatus, EsportsDiscipline, TeamSuggestion, Bet } from '@sharklog/core';
import {
  SPORTS, BET_TYPES, STRATEGIES, ESPORTS_DISCIPLINES, PICK, parseMoneyInput, expressLegs,
  impliedProbability, kellyFraction, expectedValue, recommendedStake, inPlanOdds, stakeOverPlan, strategyPlan, strategySince, activeStrategy, bankAtBetTime, combineExpressOdds, formatOddsAs, CURRENT_SCHEMA_VERSION, FREE_LIMITS, toYmd, stepProbability, side1x2,
  teamsFromBets, parseClock, choiceAfterPick, choiceAfterClear, type PickSource,
} from '@sharklog/core';
import { useTranslation } from 'react-i18next';
import { FilterPicker } from '../../components/FilterPicker';
import { Field, inputStyle } from '../../components/FormField';
import { DateField } from '../../components/DateField';
import { useFormatMoney, useCurrencySymbol } from '../../utils/useFormatMoney';
import { useOddsFormat, useFormatOddsRange, oddsKeyboard } from '../../utils/useOdds';
import { oddsFieldText, readOddsField, readLegField, legFieldText, oddsExample } from '../../utils/oddsField';
import { sportLabel, betTypeLabel, strategyLabel, disciplineLabel, teamSportLabel } from '../../utils/labels';
import { colors, signalTint, signalInk } from '../../theme/colors';
import { useBetsStore, effectiveDailyLimit } from '../../store/betsStore';
import { askForRemindersOnce, remindersCanCome } from '../../utils/reminderPermission';
import { reminderHint } from '../../utils/reminderTime';
import { clockOf } from '../../utils/clockFormat';
import { dayMonth } from '../../utils/calendar';
import { haptic } from '../../utils/haptics';
import { Analytics } from '../../services/analytics';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { SIZE, GLYPH } from '../../theme/typography';
import { themedStyles } from '../../theme/themed';
import { useBottomPad } from '../../utils/useBottomPad';
import { composePick, parseEditPick } from '../../utils/betPick';
import { uuid } from '../../utils/uuid';

const STEP_SLOP = hitSlopFor(32);

type Nav = NativeStackNavigationProp<RootStackParamList, 'AddBet'>;
type Route = RouteProp<RootStackParamList, 'AddBet'>;

type BetMode = 'single' | 'express';

/** Form state only — the stored pick is built from PICK at save time. */
type Pick1x2 = 'home' | 'draw' | 'away';

interface FormData {
  betMode: BetMode;
  team1: string;
  team2: string;
  odds: string;
  stake: string;
  sport: Sport;
  discipline: EsportsDiscipline;
  betType: BetType;
  strategy: Strategy;
  status: BetStatus;
  notes: string;
  cashoutAmount: string;
  closingOdds: string;
  bookmaker: string;
  tournament: string;
  date: string;
  time: string;
  pick1x2: Pick1x2;
  customSport: string;
  customBetType: string;
  customStrategy: string;
  // Dynamic pick fields
  handicapSide: 'home' | 'away';
  pickValue: string;
  bothScoreYes: boolean;
}

interface ExpressLeg {
  /** The leg's stored decimal ("1.91") when it came from a saved bet — see readLegField. */
  stored?: string;
  team1: string;
  team2: string;
  odds: string;
  pick: string;
  sport: Sport;
  discipline: EsportsDiscipline;
  /** Who set the leg's sport / discipline — a picked team does not override the user or the other field (choiceAfterPick). */
  sportFrom?: PickSource | undefined;
  disciplineFrom?: PickSource | undefined;
}

/** A leg with anything in it — the legs an accumulator is saved with. */
const legFilled = (l: ExpressLeg) => !!(l.team1.trim() || l.team2.trim() || l.odds.trim() || l.pick.trim());


// ── Field wrapper ─────────────────────────────────────────────────────────────


// ── Single Team Input with autocomplete ───────────────────────────────────────

function SingleTeamInput({
  value, onChange, onSubmitEditing, onPickTeam, textInputRef, placeholder, sport, discipline,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmitEditing?: () => void;
  /** A known team picked from the list — the form takes its sport and discipline (sportOfTeam). */
  onPickTeam: (team: TeamSuggestion) => void;
  textInputRef?: React.RefObject<TextInputRef | null>;
  placeholder?: string;
  sport: Sport;
  discipline: EsportsDiscipline;
}) {
  // From the bets as they are, not the stored team list: that one only added,
  // and a team whose bet moved from football to hockey stayed under both.
  const bets = useBetsStore((s) => s.bets);
  const { t } = useTranslation();
  const [focused, setFocused] = useState(false);

  // Every sport and discipline a name has, closest to the form first: a pick
  // sets the sport, so Spirit (Dota 2) is offered on a CS2 form too — badged.
  // Built only for the field being typed in (four fields watch the bets).
  const suggestions = useMemo<TeamSuggestion[]>(() => {
    if (!focused || value.length < 1) return [];
    const near = (x: TeamSuggestion) => (x.sport === sport ? 2 : 0) + (x.sport === 'esports' && x.discipline === discipline ? 1 : 0);
    return teamsFromBets(bets)
      .filter((x) => x.name.toLowerCase().includes(value.toLowerCase()))
      .sort((a, b) => near(b) - near(a) || b.usageCount - a.usageCount)
      .slice(0, 5);
  }, [bets, value, sport, discipline, focused]);

  return (
    <View style={ac.wrapper}>
      <TextInput
        {...(textInputRef ? { ref: textInputRef } : {})}
        style={inputStyle}
        placeholder={placeholder ?? t('addBet.teamPh')}
        placeholderTextColor={colors.textMuted}
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 180)}
        returnKeyType={onSubmitEditing ? 'next' : 'default'}
        onSubmitEditing={onSubmitEditing}
        blurOnSubmit={!onSubmitEditing}
      />
      {focused && suggestions.length > 0 && (
        <View style={ac.dropdown}>
          {suggestions.map((team) => {
            const badge = teamSportLabel(t, team);
            return (
              <TouchableOpacity
                key={team.id}
                style={ac.item}
                onPress={() => {
                  onChange(team.name);
                  onPickTeam(team);
                  setFocused(false);
                  onSubmitEditing?.();
                }}
                activeOpacity={0.7}
              >
                <Text style={ac.name}>{team.name}</Text>
                <View style={ac.right}>
                  {/* Every known sport, the form's own too (teamSportLabel). */}
                  {badge ? (
                    <View style={ac.badge}>
                      <Text style={ac.badgeText} numberOfLines={1}>{badge}</Text>
                    </View>
                  ) : null}
                  <Text style={ac.count}>{team.usageCount}×</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
}

const ac = themedStyles(() => ({
  wrapper: { position: 'relative' },
  dropdown: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    zIndex: 100,
    backgroundColor: colors.bgElevated,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: SPACE.xs,
    overflow: 'hidden',
  },
  item: {
    minHeight: TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  name: { fontSize: SIZE.body, color: colors.textPrimary, flex: 1 },
  // Every row has a badge now: a gap from the name, and a long discipline stays one line.
  right: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, marginLeft: SPACE.sm },
  badge: {
    backgroundColor: colors.purpleDim,
    paddingHorizontal: SPACE.xs,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: colors.purple + '44',
  },
  badgeText: { fontSize: SIZE.micro, color: colors.purpleText, fontWeight: '600' },
  count: { fontSize: SIZE.caption, color: colors.textMuted },
}));

// ── Tournament Input with autocomplete ────────────────────────────────────────

function TournamentInput({ value, onChange, scrollRef }: {
  value: string;
  onChange: (v: string) => void;
  scrollRef?: React.RefObject<ScrollView | null>;
}) {
  const bets = useBetsStore((s) => s.bets);
  // `tr`, not `t`: `t` is the tournament name in the loops below.
  const { t: tr } = useTranslation();
  const [focused, setFocused] = useState(false);

  const suggestions = useMemo<string[]>(() => {
    if (!focused) return [];
    const q = value.toLowerCase().trim();
    const counts = new Map<string, number>();
    for (const b of bets) {
      const t = b.tournament?.trim();
      if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .filter(([t]) => !q || t.toLowerCase().includes(q))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([t]) => t);
  }, [bets, value, focused]);

  return (
    <View style={ac.wrapper}>
      <TextInput
        style={inputStyle}
        placeholder={tr('addBet.tournamentPh')}
        placeholderTextColor={colors.textMuted}
        value={value}
        onChangeText={onChange}
        onFocus={() => {
          setFocused(true);
          setTimeout(() => scrollRef?.current?.scrollToEnd({ animated: true }), 120);
        }}
        onBlur={() => setTimeout(() => setFocused(false), 180)}
        returnKeyType="next"
      />
      {focused && suggestions.length > 0 && (
        <View style={ac.dropdown}>
          {suggestions.map((t) => (
            <TouchableOpacity
              key={t}
              style={ac.item}
              onPress={() => { onChange(t); setFocused(false); }}
              activeOpacity={0.7}
            >
              <Text style={ac.name}>{t}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

// ── Restore pick1x2 value from an existing 1X2 bet ────────────────────────────

function initPick1x2(editBet: { betType: BetType; pick?: string } | undefined, team2: string): Pick1x2 {
  if (!editBet || editBet.betType !== '1X2') return 'home';
  return side1x2(editBet.pick, team2);
}

// ── Kelly Helper ───────────────────────────────────────────────────────────────

function KellyHelper({ odds, bankKopecks, plan, onApply }: {
  odds: number;
  bankKopecks: number;
  /** The saved strategy: its Kelly share, and its stake as the cap. */
  plan: { kellyMultiplier: number; stakePercent: number } | undefined;
  onApply: (roubles: string) => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormatMoney();
  const [prob, setProb] = useState(0.5);
  const implied = impliedProbability(odds);
  const ev = expectedValue(odds, prob);
  // Half Kelly capped at 5% without a plan; with one, the plan's own Kelly
  // share capped at its stake — Kelly must not recommend a stake the line
  // above it then flags as over the plan's limit.
  const multiplier = plan?.kellyMultiplier ?? 0.5;
  const capPct = plan?.stakePercent ?? 5;
  const kellyPct = kellyFraction(odds, prob) * multiplier * 100;
  const stake = bankKopecks > 0 ? recommendedStake(bankKopecks, odds, prob, capPct / 100, multiplier) : 0;
  const capped = stake > 0 && kellyPct > capPct;
  const evPositive = ev > 0;

  function step(dir: 1 | -1) {
    setProb((p) => stepProbability(p, dir));
  }

  return (
    <View style={kl.container}>
      <View style={kl.impliedRow}>
        <Text style={kl.impliedLabel}>{t('addBet.impliedProb')}</Text>
        <Text style={kl.impliedValue}>{(implied * 100).toFixed(1)}%</Text>
      </View>

      <View style={kl.stepRow}>
        <Text style={kl.stepLabel}>{t('addBet.myEstimate')}</Text>
        <View style={kl.stepper}>
          <TouchableOpacity style={kl.stepBtn} hitSlop={STEP_SLOP} onPress={() => step(-1)} activeOpacity={0.7}>
            <Text style={kl.stepBtnText}>−</Text>
          </TouchableOpacity>
          <Text style={kl.stepValue}>{(prob * 100).toFixed(0)}%</Text>
          <TouchableOpacity style={kl.stepBtn} hitSlop={STEP_SLOP} onPress={() => step(1)} activeOpacity={0.7}>
            <Text style={kl.stepBtnText}>+</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={kl.resultsRow}>
        <View style={kl.resultCell}>
          <Text style={[kl.resultValue, { color: evPositive ? colors.won : colors.lost }]}>
            {ev >= 0 ? '+' : ''}{(ev * 100).toFixed(1)}%
          </Text>
          <Text style={kl.resultLabel}>EV</Text>
        </View>
        <View style={kl.resultCell}>
          <Text style={kl.resultValue}>{kellyPct.toFixed(1)}%</Text>
          <Text style={kl.resultLabel}>{plan ? `Kelly × ${multiplier}` : 'Half-Kelly'}</Text>
        </View>
        <View style={kl.resultCell}>
          <Text style={[kl.resultValue, { color: stake > 0 ? colors.accent : colors.textMuted }]}>
            {stake > 0 ? fmt(stake) : '—'}
          </Text>
          <Text style={kl.resultLabel}>{t('addBet.recStake')}</Text>
        </View>
      </View>

      {capped && (
        <Text style={kl.capNote}>
          {t(plan ? 'addBet.kellyCapPlan' : 'addBet.kellyCap', { pct: capPct })}
        </Text>
      )}

      {stake > 0 && (
        <TouchableOpacity style={kl.applyBtn} onPress={() => onApply(String(stake / 100))} activeOpacity={0.8}>
          <Text style={kl.applyText}>{t('addBet.apply', { amount: fmt(stake) })}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const kl = themedStyles(() => ({
  container: {
    backgroundColor: colors.bgElevated,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    marginBottom: SPACE.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: SPACE.md,
  },
  impliedRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  impliedLabel: { fontSize: SIZE.caption, color: colors.textMuted },
  impliedValue: { fontSize: SIZE.body, fontWeight: '600', color: colors.textSecondary },
  stepRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stepLabel: { fontSize: SIZE.body, color: colors.textPrimary, fontWeight: '500' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  stepBtn: {
    width: 32, height: 32, borderRadius: RADIUS.sm,
    backgroundColor: colors.bgCard, borderWidth: 1, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
  },
  stepBtnText: { fontSize: GLYPH.md, color: colors.textPrimary, lineHeight: 20 },
  stepValue: { fontSize: SIZE.lead, fontWeight: '700', color: colors.textPrimary, minWidth: 44, textAlign: 'center' },
  resultsRow: { flexDirection: 'row', gap: SPACE.sm },
  resultCell: { flex: 1, alignItems: 'center', gap: 3 },
  resultValue: { fontSize: SIZE.lead, fontWeight: '700', color: colors.textPrimary },
  resultLabel: { fontSize: SIZE.micro, color: colors.textMuted },
  capNote: { fontSize: SIZE.caption, color: colors.textSecondary, textAlign: 'center' },
  applyBtn: {
    minHeight: TOUCH, justifyContent: 'center',
    backgroundColor: colors.accent + '22',
    borderRadius: RADIUS.sm,
    paddingVertical: SPACE.sm,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.accent + '66',
  },
  applyText: { fontSize: SIZE.body, fontWeight: '700', color: colors.accent },
}));

// ── Main Screen ────────────────────────────────────────────────────────────────

export function AddBetScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const bottomPad = useBottomPad(40);
  const bets = useBetsStore((s) => s.bets);
  const addBet = useBetsStore((s) => s.addBet);
  const updateBet = useBetsStore((s) => s.updateBet);
  const settings = useBetsStore((s) => s.settings);
  const bankroll = useBetsStore((s) => s.bankroll);
  const canAddBet = useBetsStore((s) => s.canAddBet);
  const { t } = useTranslation();
  const fmt = useFormatMoney();
  const currency = useCurrencySymbol();
  // Odds are typed and shown in the user's format and stored decimal.
  const oddsFormat = useOddsFormat();
  const [kellyOpen, setKellyOpen] = useState(false);
  const team2Ref = useRef<TextInputRef>(null);
  const scrollRef = useRef<ScrollView>(null);

  const editBet = route.params?.betId
    ? bets.find((b) => b.id === route.params?.betId)
    : undefined;

  // Duplicating seeds the form from an existing bet but saves a NEW one, so the
  // form reads from `source` while the save branch still keys off `editBet`.
  // The result and the timestamp start fresh — a copy is a bet you are about to
  // place, not one that already has an outcome.
  const dupBet = route.params?.duplicateOf
    ? bets.find((b) => b.id === route.params?.duplicateOf)
    : undefined;
  const source = editBet ?? dupBet;
  const isDuplicate = !editBet && !!dupBet;

  const [isFreebet, setIsFreebet] = useState(source?.isFreebet ?? false);
  // Auto-expand extras when editing bet that has non-default values
  const hasExtraValues = !!(source?.tournament || source?.notes || source?.isFreebet || source?.closingOdds != null);
  const [showExtra, setShowExtra] = useState(hasExtraValues);

  const now = new Date();
  const defaultDate = toYmd(now); // LOCAL day — toISOString would stamp tomorrow's UTC date
  const defaultTime = clockOf(now);

  const initialBetMode: BetMode = source?.betType === 'express' ? 'express' : 'single';
  const eventParts = source?.betType !== 'express' ? (source?.event ?? '').split(' vs ') : [];
  const initialTeam1 = eventParts[0]?.trim() ?? '';
  const initialTeam2 = eventParts.slice(1).join(' vs ').trim();

  const buildInitialLegs = (): ExpressLeg[] => {
    const defSport: Sport = source?.sport ?? 'football';
    const defDiscipline: EsportsDiscipline = source?.discipline ?? 'csgo';
    if (source?.betType === 'express') {
      // "M80 vs NRG|1.10 / NaVi vs G2|1.85" with picks "П1 / ТБ 2.5" (or the
      // old "Экспресс") — the same reader as the card's legs (core expressLegs).
      const stored = expressLegs(source);
      if (stored.length >= 2) {
        return stored.map((leg, i) => {
          const storedOdds = leg.odds;
          const t = leg.event.split(' vs ');
          return {
            team1: t[0]?.trim() ?? '',
            team2: t[1]?.trim() ?? '',
            odds: storedOdds ? legFieldText(storedOdds, oddsFormat) : '',
            ...(storedOdds ? { stored: storedOdds } : {}),
            pick: leg.pick,
            sport: defSport,
            discipline: defDiscipline,
            // Only the first leg's sport is stored — the user's; the others
            // are a copy of it, and a picked team may still set them.
            ...(i === 0 ? { sportFrom: 'user' as const, ...(source.sport === 'esports' ? { disciplineFrom: 'user' as const } : {}) } : {}),
          };
        });
      }
    }
    return [
      { team1: '', team2: '', odds: '', pick: '', sport: defSport, discipline: defDiscipline },
      { team1: '', team2: '', odds: '', pick: '', sport: defSport, discipline: defDiscipline },
    ];
  };

  const [legs, setLegs] = useState<ExpressLeg[]>(buildInitialLegs);
  const storedLegCount = useRef(legs.filter((l) => l.stored != null).length).current;
  const legPrice = (l: ExpressLeg) => readLegField(l.odds || '', oddsFormat, l.stored);
  const legUntouched = (l: ExpressLeg) => l.stored != null && l.odds === legFieldText(l.stored, oddsFormat);
  // An accumulator nobody re-priced keeps the total it was saved with — rebuilt
  // from legs stored at two decimals, it could come out a cent different.
  const legsUntouched = source?.betType === 'express' && storedLegCount >= 2
    && legs.length === storedLegCount && legs.every(legUntouched);

  const editBetType = (source?.betType && source.betType !== 'express') ? source.betType : '1X2';
  const editPickParsed = source ? parseEditPick(editBetType, source.pick ?? '') : null;

  const { control, handleSubmit, watch, setValue, getValues, clearErrors, formState: { errors } } = useForm<FormData>({
    defaultValues: {
      betMode: initialBetMode,
      team1: initialTeam1,
      team2: initialTeam2,
      odds: source ? oddsFieldText(source.odds, oddsFormat) : '',
      stake: source ? String(source.stake / 100) : '',
      sport: source?.sport ?? 'football',
      discipline: source?.discipline ?? 'csgo',
      betType: editBetType,
      strategy: source?.strategy ?? 'value',
      // A copy has not been settled yet, and it is being placed now.
      status: isDuplicate ? 'pending' : (source?.status ?? 'pending'),
      notes: source?.notes ?? '',
      cashoutAmount: !isDuplicate && source?.cashoutAmount != null ? String(source.cashoutAmount / 100) : '',
      closingOdds: !isDuplicate && source?.closingOdds != null ? oddsFieldText(source.closingOdds, oddsFormat) : '',
      bookmaker: source?.bookmaker ?? (settings.bookmakers[0] ?? ''),
      tournament: source?.tournament ?? '',
      date: isDuplicate ? defaultDate : (source?.date ?? defaultDate),
      time: isDuplicate ? defaultTime : (source?.time ?? defaultTime),
      pick1x2: initPick1x2(source, initialTeam2),
      customSport: source?.customSport ?? '',
      customBetType: source?.customBetType ?? '',
      customStrategy: source?.customStrategy ?? '',
      handicapSide: editPickParsed?.handicapSide ?? 'home',
      pickValue: editPickParsed?.pickValue ?? '',
      bothScoreYes: editPickParsed?.bothScoreYes ?? true,
    },
  });

  const betMode = watch('betMode');
  const isSingle = betMode === 'single';
  const watchedSport = watch('sport');
  const watchedDiscipline = watch('discipline');
  const watchedBetType = watch('betType');
  const watchedStrategy = watch('strategy');
  const watchedTeam1 = watch('team1');
  const watchedTeam2 = watch('team2');
  const stakeRaw = watch('stake');
  const stakeKopecks = parseMoneyInput(stakeRaw);
  const singleOdds = readOddsField(watch('odds') || '', oddsFormat, source?.odds) ?? 0;
  const watchedStatus = watch('status');
  const cashoutRaw = watch('cashoutAmount');
  const cashoutKopecks = parseMoneyInput(cashoutRaw || '0');
  const cashoutPnl = stakeKopecks > 0 && cashoutKopecks > 0 ? cashoutKopecks - stakeKopecks : null;

  // Stake as a share of the bank — discipline feedback at the moment of the decision,
  // not in a report afterwards. Compared against the generated strategy's limit if set.
  // The bank is the one the bet will be judged by (bankAtBetTime — the bet card's
  // and the plan card's): what the book held when the bet was entered — every
  // deposit up to its day, and the results, withdrawals and reconciliations
  // recorded before it; none before money first came in. A new bet entered now
  // stands on the Bets screen's bank: measured from the start of the day, the
  // form said "bank 25 907" after two losses and a withdrawal had left 7. An
  // edited bet keeps the moment it was entered and never counts its own result.
  const watchedDate = watch('date');
  const bankAt = useMemo(() => bankAtBetTime(bets, bankroll.transactions), [bets, bankroll.transactions]);
  // A new bet is entered now: dated yesterday, that is the start of yesterday
  // (with its deposits), as the card will say once it is saved — not the end
  // of yesterday with its evening withdrawal in. Not per keystroke: the bank of
  // a bet with an entry moment is a pass over the whole book.
  const bankTotal = useMemo(() => bankAt({
    date: watchedDate,
    ...(editBet ? { id: editBet.id, createdAt: editBet.createdAt } : { createdAt: new Date().toISOString() }),
  }) ?? 0, [bankAt, watchedDate, editBet]);
  const bankShare = bankTotal > 0 && stakeKopecks > 0 ? (stakeKopecks / bankTotal) * 100 : null;
  // More own money than the whole bank: a deposit was never entered, or the
  // stake is not there to bet. Said in words — "71 428.6%" reads as nothing —
  // and not judged against the plan, as Analytics and the bet card do not.
  const overBank = !isFreebet && bankShare != null && stakeKopecks > bankTotal;
  // The plan's numbers — odds from the strategy's answers (strategyPlan) — and
  // none at all when the user switched the strategy off (activeStrategy).
  const strategy = activeStrategy(settings);
  const plan = useMemo(() => (strategy ? strategyPlan(strategy) : undefined), [strategy]);
  // The plan judges bets from the day it took effect (built, or switched back
  // on) — the card in Analytics too. A bet dated before it is not judged at
  // all: not its stake, not its odds, not its day; Kelly sizes it as with no plan.
  const planSince = strategy ? strategySince(strategy) : '';
  const planApplies = plan != null && watchedDate >= planSince;
  const strategyLimit = plan && planApplies ? plan.stakePercent : null;
  // A freebet is not own money: the plan does not judge it (nor does Analytics).
  const overLimit = !isFreebet && bankShare != null && !overBank && strategyLimit != null
    && stakeOverPlan(stakeKopecks, bankTotal, strategyLimit);
  const fmtOddsRange = useFormatOddsRange();
  // Bets already on the chosen day: a new bet past a daily limit is said before
  // it is saved. Edits are not counted — the bet is one of them.
  const dayCount = useMemo(
    () => (editBet ? 0 : bets.filter((b) => b.date === watchedDate).length),
    [bets, watchedDate, editBet],
  );
  // The daily limit in Settings is a WARNING, not a wall: a bet already placed
  // at the bookmaker belongs in the book — refusing it made the tracker lie.
  const dailyLimit = effectiveDailyLimit(settings);
  const overDailyLimit = !editBet && dailyLimit > 0 && dayCount + 1 > dailyLimit;

  // When the result reminder will come — reminderHint, from the same
  // reminderFireAt the reminder is scheduled with (kick-off plus the sport's
  // length; an accumulator's sport is its first filled leg's, as it is saved).
  // With notifications off (and not to be asked for after this save) it says
  // so instead: "I'll remind you at 21:15" was a promise that could not come.
  const watchedTime = watch('time');
  const reminderSport = isSingle ? watchedSport : (legs.find(legFilled)?.sport ?? watchedSport);
  const [remindersOk, setRemindersOk] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    remindersCanCome(!editBet).then((ok) => { if (live) setRemindersOk(ok); }).catch(() => {});
    return () => { live = false; };
  }, [editBet]);
  const hint = useMemo(() => reminderHint({
    status: watchedStatus, remindersOn: settings.betResultReminders !== false, canCome: remindersOk,
    date: watchedDate, time: watchedTime ?? '', sport: reminderSport, defaultTime,
  }), [watchedStatus, settings.betResultReminders, remindersOk, watchedDate, watchedTime, reminderSport, defaultTime]);
  const reminderWhen = useMemo(() => {
    if (hint?.kind !== 'at') return null;
    const when = new Date(hint.at);
    return toYmd(when) === toYmd(new Date()) ? clockOf(when) : `${dayMonth(toYmd(when))} ${clockOf(when)}`;
  }, [hint]);

  // Same rounding the bet is saved with, so the preview cannot promise a payout
  // the stored bet will not produce.
  const expressOdds = legsUntouched && source ? source.odds : combineExpressOdds(legs.map(legPrice));

  const activeOdds = isSingle ? singleOdds : expressOdds;
  // The day's limit and the plan's other two numbers, said at the moment of the
  // decision like the stake share. All warnings — none stops the save. The odds
  // range is a single's price: an accumulator's total is its legs multiplied.
  const planNotes: string[] = [];
  if (overDailyLimit) {
    planNotes.push(t('addBet.dayLimitOver', { n: dayCount + 1, max: dailyLimit }));
  }
  if (plan && planApplies && isSingle && activeOdds > 1 && !inPlanOdds(activeOdds, plan, oddsFormat)) {
    planNotes.push(t('addBet.planOdds', { min: fmtOddsRange(plan.oddsMin), max: fmtOddsRange(plan.oddsMax) }));
  }
  // One line per day, not two: the Settings limit, when it is over, says it.
  if (plan && planApplies && !editBet && !overDailyLimit && plan.betsPerDay > 0 && dayCount + 1 > plan.betsPerDay) {
    planNotes.push(t('addBet.planDay', { n: dayCount + 1, max: plan.betsPerDay }));
  }
  const potentialProfit = activeOdds > 1 && stakeKopecks > 0
    ? fmt(Math.round(stakeKopecks * activeOdds) - stakeKopecks)
    : null;

  useEffect(() => {
    navigation.setOptions({ title: editBet ? t('addBet.titleEdit') : t('bet.newBet') });
  }, [editBet, t]);

  // Clear field errors when switching bet mode
  useEffect(() => {
    clearErrors(['team1', 'odds', 'stake']);
  }, [betMode]);

  function updateLeg<K extends keyof ExpressLeg>(idx: number, key: K, val: ExpressLeg[K]) {
    setLegs((prev) => prev.map((l, i) => i === idx ? { ...l, [key]: val } : l));
  }
  // Picking a known team sets its sport — and, for esports, its discipline —
  // from where its bets are: Spirit as a Dota 2 team makes the bet
  // Киберспорт · Dota 2 without opening the two pickers. Not over a choice
  // already made — the user's, the saved bet's, the other field's
  // (choiceAfterPick). Who set them lives beside the form values.
  const sportFrom = useRef<PickSource | undefined>(source ? 'user' : undefined);
  const disciplineFrom = useRef<PickSource | undefined>(source?.sport === 'esports' ? 'user' : undefined);
  function pickTeamSport(field: 'team1' | 'team2', team: TeamSuggestion) {
    const next = choiceAfterPick({
      sport: getValues('sport'), discipline: getValues('discipline'),
      sportFrom: sportFrom.current, disciplineFrom: disciplineFrom.current,
    }, field, team);
    sportFrom.current = next.sportFrom;
    disciplineFrom.current = next.disciplineFrom;
    if (next.sport !== getValues('sport')) setValue('sport', next.sport);
    if (next.discipline !== getValues('discipline')) setValue('discipline', next.discipline);
  }
  function pickLegSport(idx: number, field: 'team1' | 'team2', team: TeamSuggestion) {
    setLegs((prev) => prev.map((l, i) => (i === idx ? choiceAfterPick(l, field, team) : l)));
  }
  // A team field emptied by hand gives up the sport it set (choiceAfterClear).
  function typeTeam(field: 'team1' | 'team2', v: string, onChange: (v: string) => void) {
    onChange(v);
    if (v.trim()) return;
    const next = choiceAfterClear({
      sport: getValues('sport'), discipline: getValues('discipline'),
      sportFrom: sportFrom.current, disciplineFrom: disciplineFrom.current,
    }, field);
    sportFrom.current = next.sportFrom;
    disciplineFrom.current = next.disciplineFrom;
  }
  function typeLegTeam(idx: number, field: 'team1' | 'team2', v: string) {
    setLegs((prev) => prev.map((l, i) => (i !== idx ? l : v.trim() ? { ...l, [field]: v } : choiceAfterClear({ ...l, [field]: v }, field))));
  }
  // Save with a field that does not pass (an empty team, a time like «2130»):
  // its error line can be far up the form, under opened extras — say it here.
  function onInvalid(errs: FieldErrors<FormData>) {
    const first = Object.values(errs).find((e) => typeof e?.message === 'string')?.message;
    if (typeof first === 'string') Alert.alert(t('common.error'), first);
  }


  function onSubmit(data: FormData) { try {
    const stakeVal = parseMoneyInput(data.stake);
    if (stakeVal <= 0) {
      Alert.alert(t('common.error'), t('addBet.errStake'));
      return;
    }

    if (!editBet && !canAddBet()) {
      // The one wall, same words as the "+" in the drawer: Free has used its bets.
      Alert.alert(t('bet.limitTitle'), t('bet.limitMsg', { count: FREE_LIMITS.MAX_BETS }));
      return;
    }

    const oddsError = () => (oddsFormat === 'decimal'
      ? t('addBet.errOdds')
      : t('addBet.errOddsFormat', { format: t(`oddsFormat.${oddsFormat}`), example: oddsExample(oddsFormat) }));
    // Typed but not a price in this format: said, not dropped — on an edit,
    // dropping it ERASED the stored closing odds without a word.
    const closingRead = readOddsField(data.closingOdds, oddsFormat, source?.closingOdds);
    if (data.closingOdds.trim() && closingRead == null) {
      Alert.alert(t('common.error'), oddsError());
      return;
    }
    const closingOddsVal = closingRead ?? NaN;
    const extras = {
      ...(data.sport === 'esports' ? { discipline: data.discipline } : {}),
      ...(data.notes ? { notes: data.notes } : {}),
      ...(data.tournament?.trim() ? { tournament: data.tournament.trim() } : {}),
      ...(!isNaN(closingOddsVal) && closingOddsVal > 1 ? { closingOdds: closingOddsVal } : {}),
      ...(data.sport === 'other' && data.customSport.trim() ? { customSport: data.customSport.trim() } : {}),
      ...(data.betType === 'other' && data.customBetType.trim() ? { customBetType: data.customBetType.trim() } : {}),
      ...(data.strategy === 'other' && data.customStrategy.trim() ? { customStrategy: data.customStrategy.trim() } : {}),
    };
    // On EDIT the store merges {...bet, ...updates}: a field emptied or switched
    // off must be passed as undefined, or the old value survives. «Фрибет»
    // switched off kept the bet a freebet — its loss counted as nothing — and an
    // erased note, tournament or own name of a sport came back (review
    // 2026-11-30). `extras` and `isFreebet` below put back what is set.
    const editClears = {
      notes: undefined, tournament: undefined,
      customSport: undefined, customBetType: undefined, customStrategy: undefined,
      isFreebet: isFreebet ? true : undefined,
    } as unknown as Partial<Bet>; // undefined on purpose: the key clears the stored value
    // On EDIT, an emptied closing-odds field must actively clear the stored value —
    // a plain {...bet, ...updates} merge would otherwise keep the old one.
    const closingOddsClear = { closingOdds: closingOddsVal > 1 ? closingOddsVal : undefined } as Partial<Bet>;
    const cashoutExtras = data.status === 'cashout' && data.cashoutAmount
      ? { cashoutAmount: parseMoneyInput(data.cashoutAmount) }
      : {};
    // Same merge trap as closingOdds: on EDIT, moving a bet off "cashout" has to
    // pass the key explicitly, or the old amount survives and resurfaces the next
    // time the bet is opened in this form.
    const cashoutClear = {
      cashoutAmount: data.status === 'cashout' && data.cashoutAmount
        ? parseMoneyInput(data.cashoutAmount)
        : undefined,
    } as Partial<Bet>;
    // An edited bet keeps its stored date, even an empty one an old backup
    // carried: the field says "pick a date", and saving without one must not
    // quietly move the bet to today.
    const dateVal = data.date.trim() || (editBet ? editBet.date : defaultDate);
    // HH:MM. A time saved before the field was checked passes untouched; at
    // save, a readable one («21.00») is written as «21:00» — the reminder reads
    // it either way — and an unreadable one stays as it was.
    const timeVal = data.time.trim() ? (parseClock(data.time) ?? data.time.trim()) : defaultTime;

    if (isSingle) {
      // Untouched, the stored price comes back as it was (see readOddsField).
      const oddsVal = readOddsField(data.odds, oddsFormat, source?.odds);
      if (oddsVal == null) {
        Alert.alert(t('common.error'), oddsError());
        return;
      }
      const event = [data.team1.trim(), data.team2.trim()].filter(Boolean).join(' vs ');
      if (!event) {
        Alert.alert(t('common.error'), t('addBet.errEvent'));
        return;
      }
      const pick = composePick(data);

      if (editBet) {
        updateBet(editBet.id, {
          event, pick, odds: oddsVal, stake: stakeVal,
          sport: data.sport, betType: data.betType, strategy: data.strategy,
          status: data.status, bookmaker: data.bookmaker,
          date: dateVal, time: timeVal, ...editClears, ...extras, ...closingOddsClear, ...cashoutClear,
        });
      } else {
        addBet({
          id: uuid(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
          date: dateVal, time: timeVal,
          event, pick, odds: oddsVal, stake: stakeVal,
          sport: data.sport, betType: data.betType, strategy: data.strategy,
          status: data.status, bookmaker: data.bookmaker, schemaVersion: CURRENT_SCHEMA_VERSION,
          ...extras, ...cashoutExtras, ...(isFreebet ? { isFreebet: true } : {}),
        });
        Analytics.betAdded({ sport: data.sport, betType: data.betType, bookmaker: data.bookmaker, status: data.status });
      }
    } else {
      // A leg with anything in it must be a whole leg. Dropping a mistyped one
      // saved a two-leg accumulator out of three, its teams and pick gone.
      const validLegs = legs.filter(legFilled);
      const broken = validLegs.find((l) => !l.team1.trim() || !(legPrice(l) > 1));
      if (broken) {
        Alert.alert(
          t('common.error'),
          t('addBet.errExpressLeg', { n: legs.indexOf(broken) + 1 })
            + (broken.odds.trim() && !(legPrice(broken) > 1) ? `\n${oddsError()}` : ''),
        );
        return;
      }
      if (validLegs.length < 2) {
        Alert.alert(t('common.error'), t('addBet.errExpress'));
        return;
      }
      const combinedOdds = legsUntouched && source ? source.odds : combineExpressOdds(validLegs.map(legPrice));
      // Store odds per leg in event: "M80 vs NRG|1.10 / Team Liquid vs Heroic|1.88"
      const event = validLegs
        .map((l) => {
          const evStr = [l.team1.trim(), l.team2.trim()].filter(Boolean).join(' vs ');
          // As stored if untouched; else as precise as typed (see readLegField).
          return `${evStr}|${legUntouched(l) ? l.stored : String(legPrice(l))}`;
        })
        .join(' / ');
      // Store per-leg picks in pick field: "П1 / ТБ 2.5"
      const legPicks = validLegs.map(l => l.pick.trim() || '—');
      const pickStr = legPicks.every(p => p === '—') ? PICK.EXPRESS : legPicks.join(' / ');

      // Use sport of first valid leg for the bet record
      const expressSport = validLegs[0]?.sport ?? data.sport;
      const expressDiscipline = validLegs[0]?.discipline ?? data.discipline;
      const expressExtras = {
        ...extras,
        ...(expressSport === 'esports' ? { discipline: expressDiscipline } : {}),
      };

      if (editBet) {
        updateBet(editBet.id, {
          event, pick: pickStr, odds: combinedOdds, stake: stakeVal,
          sport: expressSport, betType: 'express', strategy: data.strategy,
          status: data.status, bookmaker: data.bookmaker,
          date: dateVal, time: timeVal, ...editClears, ...expressExtras, ...closingOddsClear, ...cashoutClear,
        });
      } else {
        addBet({
          id: uuid(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
          date: dateVal, time: timeVal,
          event, pick: pickStr, odds: combinedOdds, stake: stakeVal,
          sport: expressSport, betType: 'express', strategy: data.strategy,
          status: data.status, bookmaker: data.bookmaker, schemaVersion: CURRENT_SCHEMA_VERSION,
          ...expressExtras, ...cashoutExtras, ...(isFreebet ? { isFreebet: true } : {}),
        });
      }
    }

    haptic.success();
    // The first bet waiting for a result is when its reminder starts to matter.
    if (!editBet && data.status === 'pending') askForRemindersOnce();
    navigation.goBack();
  } catch (e) {
    Alert.alert(t('common.error'), e instanceof Error ? e.message : String(e));
  } }

  // Core's maps give the KEYS (and their order); the label comes from the locale.
  const sportOptions = (Object.keys(SPORTS) as Sport[]).map((k) => ({ key: k, label: sportLabel(t, k), icon: sportGlyph(k) }));
  const betTypeOptions = (Object.keys(BET_TYPES) as BetType[])
    .filter((k) => k !== 'express')
    .map((k) => ({ key: k, label: betTypeLabel(t, k) }));
  const strategyOptions = (Object.keys(STRATEGIES) as Strategy[]).map((k) => ({ key: k, label: strategyLabel(t, k) }));
  const disciplineOptions = (Object.keys(ESPORTS_DISCIPLINES) as EsportsDiscipline[])
    .map((k) => ({ key: k, label: disciplineLabel(t, k), icon: disciplineGlyph(k) }));

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: bottomPad }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Bet mode toggle ─── */}
        <Controller
          control={control}
          name="betMode"
          render={({ field: { onChange, value } }) => (
            <View style={styles.betModeRow}>
              <TouchableOpacity
                style={[styles.betModeBtn, value === 'single' && styles.betModeBtnActive]}
                onPress={() => { onChange('single'); haptic.selection(); }}
                activeOpacity={0.8}
              >
                <Text style={[styles.betModeTxt, value === 'single' && styles.betModeTxtActive]}>
                  {t('addBet.modeSingle')}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.betModeBtn, value === 'express' && styles.betModeBtnActive]}
                onPress={() => { onChange('express'); haptic.selection(); }}
                activeOpacity={0.8}
              >
                <Text style={[styles.betModeTxt, value === 'express' && styles.betModeTxtActive]}>
                  {t('addBet.modeExpress')}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        />

        {/* ── Single mode ─── */}
        {isSingle && (
          <>
            <Field label={t('addBet.team1Req')} {...(errors.team1?.message ? { error: errors.team1.message } : {})}>
              <Controller
                control={control}
                name="team1"
                rules={{ validate: (v) => !!v.trim() || t('addBet.errTeam') }}
                render={({ field: { onChange, value } }) => (
                  <SingleTeamInput
                    value={value}
                    onChange={(v) => typeTeam('team1', v, onChange)}
                    onSubmitEditing={() => team2Ref.current?.focus()}
                    onPickTeam={(team) => pickTeamSport('team1', team)}
                    placeholder="NaVi, FC Barcelona..."
                    sport={watchedSport}
                    discipline={watchedDiscipline}
                  />
                )}
              />
            </Field>

            <Field label={t('bet.team2')}>
              <Controller
                control={control}
                name="team2"
                render={({ field: { onChange, value } }) => (
                  <SingleTeamInput
                    value={value}
                    onChange={(v) => typeTeam('team2', v, onChange)}
                    textInputRef={team2Ref}
                    onPickTeam={(team) => pickTeamSport('team2', team)}
                    placeholder="Virtus.pro, Real Madrid..."
                    sport={watchedSport}
                    discipline={watchedDiscipline}
                  />
                )}
              />
            </Field>

            <View style={styles.row2}>
              <Field
                style={styles.half}
                label={t('addBet.oddsReq')}
                // Any format but decimal: what the typed quote is as a price.
                hint={oddsFormat !== 'decimal' && singleOdds > 1
                  ? t('addBet.oddsAsDecimal', { odds: singleOdds.toFixed(2), prob: `${(100 / singleOdds).toFixed(1)}%` })
                  : null}
                {...(errors.odds?.message ? { error: errors.odds.message } : {})}
              >
                <Controller
                  control={control}
                  name="odds"
                  render={({ field: { onChange, value } }) => (
                    <TextInput
                      style={inputStyle}
                      placeholder={oddsExample(oddsFormat)}
                      placeholderTextColor={colors.textMuted}
                      value={value}
                      onChangeText={onChange}
                      keyboardType={oddsKeyboard(oddsFormat)}
                    />
                  )}
                />
              </Field>

              <Field style={styles.half} label={t('addBet.stakeReq', { currency })} {...(errors.stake?.message ? { error: errors.stake.message } : {})}>
                <Controller
                  control={control}
                  name="stake"
                  render={({ field: { onChange, value } }) => (
                    <TextInput
                      style={inputStyle}
                      placeholder="1000"
                      placeholderTextColor={colors.textMuted}
                      value={value}
                      onChangeText={onChange}
                      keyboardType="decimal-pad"
                    />
                  )}
                />
              </Field>
            </View>
          </>
        )}

        {/* ── Express mode ─── */}
        {!isSingle && (
          <>
            {legs.map((leg, i) => (
              <View key={i} style={styles.legCard}>
                <View style={styles.legHeader}>
                  <Text style={styles.legTitle}>{t('addBet.match', { n: i + 1 })}</Text>
                  {legs.length > 2 && (
                    <TouchableOpacity
                      onPress={() => setLegs((prev) => prev.filter((_, j) => j !== i))}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Text style={styles.legRemove}>✕</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {/* Per-leg sport (and discipline for esports): one row of pickers,
                    not chip rows — a leg stays the same height however many
                    sports there are. */}
                <View style={styles.legPickerRow}>
                  <FilterPicker
                    label={t('bet.sport')}
                    options={sportOptions}
                    value={leg.sport}
                    onChange={(v) => setLegs((prev) => prev.map((l, j) => (j === i ? { ...l, sport: v, sportFrom: 'user' } : l)))}
                  />
                  {leg.sport === 'esports' && (
                    <FilterPicker
                      label={t('addBet.discipline')}
                      options={disciplineOptions}
                      value={leg.discipline}
                      onChange={(v) => setLegs((prev) => prev.map((l, j) => (j === i ? { ...l, discipline: v, disciplineFrom: 'user' } : l)))}
                    />
                  )}
                </View>

                <View style={{ marginBottom: SPACE.sm }}>
                  <SingleTeamInput
                    value={leg.team1}
                    onChange={(v) => typeLegTeam(i, 'team1', v)}
                    onPickTeam={(team) => pickLegSport(i, 'team1', team)}
                    placeholder={t('bet.team1')}
                    sport={leg.sport}
                    discipline={leg.discipline}
                  />
                </View>
                <View style={{ marginBottom: SPACE.sm }}>
                  <SingleTeamInput
                    value={leg.team2}
                    onChange={(v) => typeLegTeam(i, 'team2', v)}
                    onPickTeam={(team) => pickLegSport(i, 'team2', team)}
                    placeholder={t('bet.team2')}
                    sport={leg.sport}
                    discipline={leg.discipline}
                  />
                </View>
                <View style={styles.legOddsRow}>
                  <TextInput
                    style={[inputStyle, { flex: 1 }]}
                    placeholder={t('bet.pickOdds')}
                    placeholderTextColor={colors.textMuted}
                    value={leg.odds}
                    onChangeText={(v) => updateLeg(i, 'odds', v)}
                    keyboardType={oddsKeyboard(oddsFormat)}
                  />
                  <TextInput
                    style={[inputStyle, { flex: 2 }]}
                    placeholder={t('addBet.legPickPh')}
                    placeholderTextColor={colors.textMuted}
                    value={leg.pick}
                    onChangeText={(v) => updateLeg(i, 'pick', v)}
                    returnKeyType="next"
                  />
                </View>
              </View>
            ))}

            <TouchableOpacity
              style={styles.addLegBtn}
              onPress={() => setLegs((prev) => [...prev, { team1: '', team2: '', odds: '', pick: '', sport: watchedSport, discipline: watchedDiscipline }])}
              activeOpacity={0.8}
            >
              <Text style={styles.addLegText}>{t('bet.addMatch')}</Text>
            </TouchableOpacity>

            {expressOdds > 1 && (
              <View style={styles.expressOddsRow}>
                <Text style={styles.expressOddsLabel}>{t('addBet.totalOdds')}</Text>
                <Text style={styles.expressOddsValue}>{formatOddsAs(expressOdds, oddsFormat)}</Text>
              </View>
            )}

            <Field label={t('addBet.stakeReq', { currency })}>
              <Controller
                control={control}
                name="stake"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    style={inputStyle}
                    placeholder="1000"
                    placeholderTextColor={colors.textMuted}
                    value={value}
                    onChangeText={onChange}
                    keyboardType="decimal-pad"
                  />
                )}
              />
            </Field>
          </>
        )}

        {/* ── Profit preview ─── */}
        {potentialProfit && (
          <View style={styles.winPreview}>
            <Text style={styles.winLabel}>{t('addBet.profitIfWin')}</Text>
            <Text style={styles.winAmount}>{potentialProfit}</Text>
          </View>
        )}

        {bankShare != null && (
          <View style={[styles.bankShare, (overLimit || overBank) && styles.bankShareWarn]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.bankShareLabel}>{t('addBet.bankShare')}</Text>
              <Text style={styles.bankShareBank}>{t('addBet.bankLine', { amount: fmt(bankTotal) })}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[styles.bankShareValue, { color: overLimit || overBank ? colors.lost : colors.accent }]}>
                {overBank ? t('addBet.overBank') : `${bankShare.toFixed(1)}%`}
              </Text>
              {strategyLimit != null && !overBank && (
                <Text style={[styles.bankShareHint, overLimit && { color: colors.lost }]}>
                  {overLimit ? t('addBet.overLimit', { pct: strategyLimit }) : t('addBet.limitPct', { pct: strategyLimit })}
                </Text>
              )}
            </View>
          </View>
        )}

        {planNotes.length > 0 && (
          <View style={styles.planNote}>
            {planNotes.map((line) => (
              <Text key={line} style={styles.planNoteText}>{line}</Text>
            ))}
          </View>
        )}

        {/* ── Kelly calculator (single only) ─── */}
        {isSingle && singleOdds > 1 && (
          <TouchableOpacity
            style={[styles.kellyToggle, kellyOpen && styles.kellyToggleActive]}
            onPress={() => { haptic.selection(); setKellyOpen((v) => !v); }}
            activeOpacity={0.8}
          >
            <Text style={[styles.kellyToggleText, kellyOpen && styles.kellyToggleTextActive]}>
              📊 {t('bet.kelly')} {kellyOpen ? '▲' : '▼'}
            </Text>
          </TouchableOpacity>
        )}

        {isSingle && kellyOpen && singleOdds > 1 && (
          <KellyHelper
            odds={singleOdds}
            bankKopecks={bankTotal}
            plan={planApplies ? plan : undefined}
            onApply={(v) => { setValue('stake', v); haptic.success(); }}
          />
        )}

        {/* ── Sport and bet type: one row of two pickers (single only; express
            picks a sport per leg). Each shows its current value and opens a
            sheet with every option — the same control as the bet list's filters.
            Chip rows either ran off the screen sideways or, wrapped, took six
            lines of the form for two choices. ─── */}
        {isSingle && (
          <>
            <View style={styles.pickerRow}>
              <Controller
                control={control}
                name="sport"
                render={({ field: { onChange, value } }) => (
                  <FilterPicker label={t('bet.sport')} options={sportOptions} value={value} onChange={(v) => { sportFrom.current = 'user'; onChange(v); }} />
                )}
              />
              <Controller
                control={control}
                name="betType"
                render={({ field: { onChange, value } }) => (
                  <FilterPicker label={t('bet.betType')} options={betTypeOptions} value={value} onChange={onChange} />
                )}
              />
            </View>

            {watchedSport === 'other' && (
              <Field label={t('addBet.customSport')}>
                <Controller
                  control={control}
                  name="customSport"
                  render={({ field: { onChange, value } }) => (
                    <TextInput
                      style={inputStyle}
                      placeholder={t('addBet.customSportPh')}
                      placeholderTextColor={colors.textMuted}
                      value={value}
                      onChangeText={onChange}
                    />
                  )}
                />
              </Field>
            )}

            {watchedSport === 'esports' && (
              <View style={styles.pickerRow}>
                <Controller
                  control={control}
                  name="discipline"
                  render={({ field: { onChange, value } }) => (
                    <FilterPicker label={t('addBet.discipline')} options={disciplineOptions} value={value} onChange={(v) => { disciplineFrom.current = 'user'; onChange(v); }} />
                  )}
                />
              </View>
            )}
          </>
        )}

        {/* ── П1/Ничья/П2 outcome picker (only for 1X2 single) ─── */}
        {isSingle && watchedBetType === '1X2' && (
          <Field label={t('bet.pick')}>
            <Controller
              control={control}
              name="pick1x2"
              render={({ field: { onChange, value } }) => (
                <View style={styles.outcomePicker}>
                  {(['home', 'draw', 'away'] as const).map((choice) => {
                    // The button LABEL follows the language; the stored pick is
                    // built from PICK on save, whatever this says.
                    const label = choice === 'home'
                      ? (watchedTeam1.trim() || t('picks.home'))
                      : choice === 'away'
                      ? (watchedTeam2.trim() || t('picks.away'))
                      : t('picks.draw');
                    return (
                      <TouchableOpacity
                        key={choice}
                        style={[styles.outcomeBtn, value === choice && styles.outcomeBtnActive]}
                        onPress={() => { onChange(choice); haptic.selection(); }}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.outcomeTxt, value === choice && styles.outcomeTxtActive]}>
                          {label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            />
          </Field>
        )}

        {/* ── Custom bet type label (when betType === 'other') ─── */}
        {isSingle && watchedBetType === 'other' && (
          <Field label={t('addBet.customBetType')}>
            <Controller
              control={control}
              name="customBetType"
              render={({ field: { onChange, value } }) => (
                <TextInput
                  style={inputStyle}
                  placeholder={t('addBet.customBetTypePh')}
                  placeholderTextColor={colors.textMuted}
                  value={value}
                  onChangeText={onChange}
                />
              )}
            />
          </Field>
        )}

        {/* ── Handicap: side + value ─── */}
        {isSingle && watchedBetType === 'handicap' && (
          <>
            <Field label={t('betTypes.handicap')}>
              <Controller
                control={control}
                name="handicapSide"
                render={({ field: { onChange, value } }) => (
                  <View style={styles.outcomePicker}>
                    {(['home', 'away'] as const).map((side) => {
                      const label = side === 'home'
                        ? `${t('picks.handicapHome')}${watchedTeam1.trim() ? ` (${watchedTeam1.trim()})` : ''}`
                        : `${t('picks.handicapAway')}${watchedTeam2.trim() ? ` (${watchedTeam2.trim()})` : ''}`;
                      return (
                        <TouchableOpacity
                          key={side}
                          style={[styles.outcomeBtn, value === side && styles.outcomeBtnActive]}
                          onPress={() => { onChange(side); haptic.selection(); }}
                          activeOpacity={0.8}
                        >
                          <Text style={[styles.outcomeTxt, value === side && styles.outcomeTxtActive]}>
                            {label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              />
            </Field>
            <Field label={t('addBet.handicapValue')}>
              <Controller
                control={control}
                name="pickValue"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    style={inputStyle}
                    placeholder="-1.5"
                    placeholderTextColor={colors.textMuted}
                    value={value}
                    onChangeText={onChange}
                    keyboardType="numbers-and-punctuation"
                  />
                )}
              />
            </Field>
          </>
        )}

        {/* ── Total: threshold ─── */}
        {isSingle && (watchedBetType === 'total_over' || watchedBetType === 'total_under') && (
          <Field label={watchedBetType === 'total_over' ? t('addBet.totalOverValue') : t('addBet.totalUnderValue')}>
            <Controller
              control={control}
              name="pickValue"
              render={({ field: { onChange, value } }) => (
                <TextInput
                  style={inputStyle}
                  placeholder="2.5"
                  placeholderTextColor={colors.textMuted}
                  value={value}
                  onChangeText={onChange}
                  keyboardType="decimal-pad"
                />
              )}
            />
          </Field>
        )}

        {/* ── Both score: yes / no ─── */}
        {isSingle && watchedBetType === 'both_score' && (
          <Field label={t('addBet.bothScore')}>
            <Controller
              control={control}
              name="bothScoreYes"
              render={({ field: { onChange, value } }) => (
                <View style={styles.outcomePicker}>
                  {([true, false] as const).map((yes) => (
                    <TouchableOpacity
                      key={String(yes)}
                      style={[styles.outcomeBtn, value === yes && styles.outcomeBtnActive]}
                      onPress={() => { onChange(yes); haptic.selection(); }}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.outcomeTxt, value === yes && styles.outcomeTxtActive]}>
                        {yes ? t('picks.yes') : t('picks.no')}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            />
          </Field>
        )}

        {/* ── Exact score: free text ─── */}
        {isSingle && watchedBetType === 'exact_score' && (
          <Field label={t('addBet.exactScore')}>
            <Controller
              control={control}
              name="pickValue"
              render={({ field: { onChange, value } }) => (
                <TextInput
                  style={inputStyle}
                  placeholder="2:1"
                  placeholderTextColor={colors.textMuted}
                  value={value}
                  onChangeText={onChange}
                  keyboardType="numbers-and-punctuation"
                />
              )}
            />
          </Field>
        )}

        {/* ── Date + kick-off ─── */}
        {/* Out of the folded extras: the result reminder fires at kick-off plus
            the match's length, and with the time hidden it stayed the moment the
            bet was typed in — a bet placed in the morning on an evening match
            reminded by lunchtime (report from a phone). The line under it says
            when the reminder will come. */}
        <View style={styles.row2}>
          <Field style={styles.half} label={t('bet.date')}>
            {/* A calendar, not a YYYY-MM-DD box: a typed "5.11" was saved as
                is and the bet fell out of every day it belonged to. */}
            <Controller
              control={control}
              name="date"
              render={({ field: { onChange, value } }) => (
                <DateField label={t('bet.date')} value={value} onChange={onChange} placeholder={t('datePicker.pick')} />
              )}
            />
          </Field>
          <Field
            style={styles.half}
            label={isSingle ? t('addBet.matchTime') : t('addBet.matchTimeExpress')}
            {...(errors.time?.message ? { error: errors.time.message } : {})}
          >
            {/* HH:MM: «2130», «21:» or «25:00» were saved as typed, and the
                reminder timed by them never came. A time saved before the
                check passes while untouched. The ref lets a failed save focus
                the field. */}
            <Controller
              control={control}
              name="time"
              rules={{ validate: (v) => !v.trim() || parseClock(v) !== null || (editBet != null && v === editBet.time) || t('addBet.errTime') }}
              render={({ field: { onChange, value, ref } }) => (
                <TextInput
                  ref={ref}
                  style={inputStyle}
                  placeholder={t('addBet.timePh')}
                  placeholderTextColor={colors.textMuted}
                  value={value}
                  onChangeText={onChange}
                  keyboardType="numbers-and-punctuation"
                />
              )}
            />
          </Field>
        </View>
        {reminderWhen !== null ? (
          <Text style={styles.remindAt}>{t('addBet.remindAt', { when: reminderWhen })}</Text>
        ) : hint?.kind === 'off' ? (
          <Text style={styles.remindAt}>{t('addBet.remindOff')}</Text>
        ) : null}

        {/* ── Extra fields toggle ─── */}
        <TouchableOpacity
          style={styles.extraToggle}
          onPress={() => { haptic.selection(); setShowExtra((v) => !v); }}
          activeOpacity={0.8}
        >
          <Text style={styles.extraToggleText}>
            {showExtra ? `▲  ${t('addBet.extraHide')}` : `▼  ${t('addBet.extraShow')}`}
          </Text>
        </TouchableOpacity>

        {showExtra && (
          <>
            <Controller
              control={control}
              name="strategy"
              render={({ field: { onChange, value } }) => (
                <View style={styles.pickerRow}>
                  <FilterPicker label={t('bet.strategy')} options={strategyOptions} value={value} onChange={onChange} />
                </View>
              )}
            />

            {watchedStrategy === 'other' && (
              <Field label={t('addBet.customStrategy')}>
                <Controller
                  control={control}
                  name="customStrategy"
                  render={({ field: { onChange, value } }) => (
                    <TextInput
                      style={inputStyle}
                      placeholder={t('addBet.customStrategyPh')}
                      placeholderTextColor={colors.textMuted}
                      value={value}
                      onChangeText={onChange}
                    />
                  )}
                />
              </Field>
            )}

            {/* ── Bookmaker ─── */}
            <Field label={t('bet.bookmaker')}>
              <Controller
                control={control}
                name="bookmaker"
                render={({ field: { onChange, value } }) => (
                  <View style={styles.bookmakers}>
                    {settings.bookmakers.map((bk) => (
                      <TouchableOpacity
                        key={bk}
                        style={[styles.bkBtn, value === bk && styles.bkBtnActive]}
                        onPress={() => onChange(bk)}
                      >
                        <Text style={[styles.bkText, value === bk && styles.bkTextActive]}>{bk}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              />
            </Field>

            {/* ── Tournament + Notes ─── */}
            <Field label={t('bet.tournament')}>
              <Controller
                control={control}
                name="tournament"
                render={({ field: { onChange, value } }) => (
                  <TournamentInput value={value} onChange={onChange} scrollRef={scrollRef} />
                )}
              />
            </Field>

            <Field label={t('addBet.closingOdds')}>
              <Controller
                control={control}
                name="closingOdds"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    style={inputStyle}
                    placeholder={t('addBet.closingOddsPh', { example: oddsExample(oddsFormat, 1.95) })}
                    placeholderTextColor={colors.textMuted}
                    value={value}
                    onChangeText={onChange}
                    keyboardType={oddsKeyboard(oddsFormat)}
                  />
                )}
              />
            </Field>

            <Field label={t('bet.notes')}>
              <Controller
                control={control}
                name="notes"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    style={[inputStyle, styles.notes]}
                    placeholder={t('addBet.notesPh')}
                    placeholderTextColor={colors.textMuted}
                    value={value}
                    onChangeText={onChange}
                    multiline
                    numberOfLines={3}
                    textAlignVertical="top"
                  />
                )}
              />
            </Field>

            {/* ── Freebet toggle ─── */}
            <TouchableOpacity
              style={[styles.freebetToggle, isFreebet && styles.freebetToggleActive]}
              onPress={() => { haptic.selection(); setIsFreebet((v) => !v); }}
              activeOpacity={0.8}
            >
              <Text style={[styles.freebetToggleText, isFreebet && styles.freebetToggleTextActive]}>
                🎁 {isFreebet ? t('addBet.freebetOn', { currency }) : t('addBet.freebetOff')}
              </Text>
            </TouchableOpacity>
          </>
        )}

        {/* ── Status (edit only) ─── */}
        {editBet && (
          <Controller
            control={control}
            name="status"
            render={({ field: { onChange, value } }) => (
              <View style={styles.pickerRow}>
                <FilterPicker
                  label={t('common.status')}
                  // The same words as the status badge on the card ("Поражение",
                  // not this form's own "Проигрыш").
                  options={(['pending', 'won', 'lost', 'refund', 'cashout'] as BetStatus[])
                    .map((k) => ({ key: k, label: t(`status.${k}`) }))}
                  value={value}
                  onChange={onChange}
                />
              </View>
            )}
          />
        )}

        {editBet && watchedStatus === 'cashout' && (
          <>
            <Field label={t('addBet.cashoutAmount', { currency })}>
              <Controller
                control={control}
                name="cashoutAmount"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    style={inputStyle}
                    placeholder="500"
                    placeholderTextColor={colors.textMuted}
                    value={value}
                    onChangeText={onChange}
                    keyboardType="decimal-pad"
                  />
                )}
              />
            </Field>
            {cashoutPnl !== null && (
              <View style={styles.winPreview}>
                <Text style={styles.winLabel}>{t('addBet.cashoutResult')}</Text>
                <Text style={[styles.winAmount, { color: cashoutPnl >= 0 ? colors.won : colors.lost }]}>
                  {cashoutPnl >= 0 ? '+' : ''}{fmt(cashoutPnl)}
                </Text>
              </View>
            )}
          </>
        )}

        <TouchableOpacity style={styles.submitBtn} onPress={handleSubmit(onSubmit, onInvalid)} activeOpacity={0.85}>
          <Text style={styles.submitText}>
            {editBet ? t('addBet.submitEdit') : t('bet.add')}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themedStyles(() => ({
  flex: { flex: 1, backgroundColor: colors.bg },
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: SPACE.lg, paddingBottom: 40 },
  row2: { flexDirection: 'row', gap: SPACE.md },
  // A field in a row takes its half. Without it the field was as wide as its
  // label on Android ("СУММА (₽) *") and ran off the screen on the web.
  half: { flex: 1 },

  betModeRow: {
    flexDirection: 'row',
    backgroundColor: colors.bgCard,
    borderRadius: RADIUS.md,
    padding: SPACE.xs,
    marginBottom: SPACE.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  betModeBtn: {
    minHeight: TOUCH, justifyContent: 'center',
    flex: 1,
    paddingVertical: SPACE.sm,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
  },
  betModeBtnActive: { backgroundColor: colors.purple },
  betModeTxt: { fontSize: SIZE.lead, fontWeight: '600', color: colors.textSecondary },
  betModeTxtActive: { color: '#fff' },

  legCard: {
    backgroundColor: colors.bgCard,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    marginBottom: SPACE.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  legOddsRow: { flexDirection: 'row', gap: SPACE.sm },
  legHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACE.sm,
  },
  legTitle: {
    fontSize: SIZE.caption,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  legRemove: { fontSize: SIZE.lead, color: colors.lost },
  // Pickers side by side: sport + bet type, sport + discipline, or one alone.
  pickerRow: { flexDirection: 'row', gap: SPACE.sm, marginBottom: SPACE.lg },
  legPickerRow: { flexDirection: 'row', gap: SPACE.sm, marginBottom: SPACE.sm },
  addLegBtn: {
    minHeight: TOUCH, justifyContent: 'center',
    paddingVertical: SPACE.md,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: colors.purple + '88',
    borderStyle: 'dashed',
    alignItems: 'center',
    marginBottom: SPACE.md,
  },
  addLegText: { fontSize: SIZE.body, fontWeight: '600', color: colors.purpleText },
  expressOddsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.purpleDim,
    borderRadius: RADIUS.sm,
    padding: SPACE.md,
    marginBottom: SPACE.lg,
    borderWidth: 1,
    borderColor: colors.purple + '44',
  },
  expressOddsLabel: { fontSize: SIZE.body, color: colors.purpleText },
  expressOddsValue: { fontSize: SIZE.title, fontWeight: '700', color: colors.purpleText },

  winPreview: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.accentDim,
    borderRadius: RADIUS.sm,
    padding: SPACE.md,
    marginBottom: SPACE.lg,
  },
  winLabel: { fontSize: SIZE.body, color: colors.accent },
  winAmount: { fontSize: SIZE.lead, fontWeight: '700', color: colors.accent },

  extraToggle: {
    minHeight: TOUCH, justifyContent: 'center',
    paddingVertical: SPACE.md,
    paddingHorizontal: SPACE.md,
    backgroundColor: colors.bgElevated,
    borderRadius: RADIUS.sm,
    marginBottom: SPACE.lg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  extraToggleText: {
    fontSize: SIZE.body,
    color: colors.purpleText,
    fontWeight: '600',
  },
  freebetToggle: {
    minHeight: TOUCH, justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderRadius: RADIUS.sm,
    backgroundColor: colors.bgCard,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: SPACE.md,
  },
  freebetToggleActive: { borderColor: colors.accent + '66', backgroundColor: colors.accentDim },
  freebetToggleText: { fontSize: SIZE.body, color: colors.textSecondary },
  freebetToggleTextActive: { color: colors.accent, fontWeight: '600' },
  kellyToggle: {
    minHeight: TOUCH, justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderRadius: RADIUS.sm,
    backgroundColor: colors.bgCard,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: SPACE.md,
  },
  kellyToggleActive: { borderColor: colors.accent + '66', backgroundColor: colors.accentDim },
  kellyToggleText: { fontSize: SIZE.body, color: colors.textSecondary },
  kellyToggleTextActive: { color: colors.accent, fontWeight: '600' },

  bookmakers: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs },
  bkBtn: {
    minHeight: TOUCH, justifyContent: 'center',
    paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm,
    borderRadius: RADIUS.sm, backgroundColor: colors.bgCard,
    borderWidth: 1, borderColor: colors.border,
  },
  bkBtnActive: { backgroundColor: colors.purple, borderColor: colors.purple },
  bkText: { fontSize: SIZE.body, color: colors.textSecondary },
  bkTextActive: { color: '#fff', fontWeight: '700' },
  notes: { height: 80 },
  bankShare: {
    flexDirection: 'row', alignItems: 'center',
    marginBottom: SPACE.lg, padding: SPACE.md, borderRadius: RADIUS.md,
    backgroundColor: colors.bgCard, borderWidth: 1, borderColor: colors.border,
  },
  bankShareWarn: { borderColor: colors.lost + '77', backgroundColor: colors.lost + '11' },
  bankShareLabel: { fontSize: SIZE.caption, color: colors.textSecondary, fontWeight: '600' },
  bankShareBank: { fontSize: SIZE.micro, color: colors.textMuted, marginTop: 2 },
  bankShareValue: { fontSize: SIZE.title, fontWeight: '800' },
  bankShareHint: { fontSize: SIZE.micro, color: colors.textMuted, marginTop: 2 },
  planNote: {
    marginBottom: SPACE.lg, padding: SPACE.md, borderRadius: RADIUS.md, gap: SPACE.xs,
    backgroundColor: signalTint(colors.pending, 0.094), borderWidth: 1, borderColor: signalTint(colors.pending, 0.333),
  },
  planNoteText: { fontSize: SIZE.caption, fontWeight: '600', color: signalInk(colors.pending) },
  // Under the date and kick-off: when the result reminder will come.
  remindAt: { fontSize: SIZE.caption, color: colors.textMuted, marginTop: -SPACE.sm, marginBottom: SPACE.lg },
  outcomePicker: {
    flexDirection: 'row',
    gap: SPACE.sm,
  },
  outcomeBtn: {
    minHeight: TOUCH, justifyContent: 'center',
    flex: 1,
    paddingVertical: SPACE.md,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    backgroundColor: colors.bgCard,
    borderWidth: 1,
    borderColor: colors.border,
  },
  outcomeBtnActive: {
    backgroundColor: colors.purple,
    borderColor: colors.purple,
  },
  outcomeTxt: {
    fontSize: SIZE.body,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  outcomeTxtActive: { color: '#fff' },
  submitBtn: {
    backgroundColor: colors.purple,
    borderRadius: RADIUS.md,
    paddingVertical: SPACE.lg,
    alignItems: 'center',
    marginTop: SPACE.sm,
  },
  submitText: { fontSize: SIZE.lead, fontWeight: '700', color: '#fff' },
}));
