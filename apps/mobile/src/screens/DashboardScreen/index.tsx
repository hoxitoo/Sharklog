import { useState, useMemo, useEffect, useRef } from 'react';
import { SPACE, RADIUS, TOUCH } from '../../theme/layout';
import { View, ScrollView, TouchableOpacity, useWindowDimensions } from 'react-native';
import { AppText as Text } from '../../components/AppText';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { calcDashboard, isInTilt, calcDailyBreakdown, currentBank, summarizeDays, cashFlow, toYmd, activeStrategy, strategyPlan, playedOrder, newestPlayedFirst, calcHeatmap, heatLevel } from '@sharklog/core';
import type { Bet, DayStats, HeatDay } from '@sharklog/core';
import { useBetsStore, effectiveTiltThreshold } from '../../store/betsStore';
import { colors, signalInk, signalTint, toneSurface } from '../../theme/colors';
import { cardSurface, tileStyle } from '../../components/Card';
import { ScreenHeader } from '../../components/ScreenHeader';
import { ResponsibleGamblingBanner } from '../../components/ResponsibleGamblingBanner';
import { Coachmark } from '../../components/Coachmark';
import { haptic } from '../../utils/haptics';
import { useDrawer } from '../../components/DrawerContext';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { useFormatMoney } from '../../utils/useFormatMoney';
import { useFormatOddsRange, useOddsFormat } from '../../utils/useOdds';
import { oddsBadge } from '../../utils/oddsField';
import { DailyChart, ChartLegend, SERIES } from './DailyChart';
import { ExpandedDashboard } from './ExpandedDashboard';
import { SIZE, GLYPH, numeric } from '../../theme/typography';
import { useTranslation } from 'react-i18next';
import { dateLocale } from '../../i18n';
import { pickLabel, displayEvent } from '../../utils/labels';
import { newestEntered } from '../../utils/recentBets';
import { strategyName } from '../../utils/strategyText';
import { themedStyles } from '../../theme/themed';
import { useBottomPad } from '../../utils/useBottomPad';
import { dayMonth } from '../../utils/calendar';
import { PERIOD_OPTIONS, periodCutoff, betsAfter, type Period } from '../../utils/period';

type Nav = NativeStackNavigationProp<RootStackParamList>;

function WLStrip({ bets }: { bets: Bet[] }) {
  const { t } = useTranslation();
  // The latest RESULTS by when the match was played — the order the current
  // streak and the tilt banner next to it count in (byPlayedAt). By `createdAt`
  // a bet typed in after the fact showed as the newest result. Memoised: it
  // sorted every bet on each render of the dashboard.
  const last7 = useMemo(
    () => newestPlayedFirst(playedOrder(bets).filter((b) => b.status !== 'pending')).slice(0, 7).reverse(),
    [bets],
  );
  if (last7.length === 0) return null;

  return (
    <View style={wl.container}>
      <Text style={wl.title}>{t('dashboard.lastResults', { count: last7.length })}</Text>
      <View style={wl.row}>
        {last7.map((b, i) => (
          <View
            key={b.id + i}
            style={[
              wl.square,
              b.status === 'won' && wl.squareW,
              b.status === 'lost' && wl.squareL,
              (b.status === 'refund' || b.status === 'cashout') && wl.squareR,
            ]}
          >
            <Text style={[wl.letter, {
              color: signalInk(b.status === 'won' ? colors.won
                : b.status === 'lost' ? colors.lost
                : colors.refund),
            }]}>
              {b.status === 'won' ? 'W' : b.status === 'lost' ? 'L' : b.status === 'cashout' ? 'C' : 'R'}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const wl = themedStyles(() => ({
  container: {
    ...cardSurface, ...toneSurface('violet'),
    marginHorizontal: SPACE.lg, marginBottom: SPACE.md, padding: SPACE.lg,
  },
  title: { fontSize: SIZE.caption, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: SPACE.sm },
  row: { flexDirection: 'row', gap: SPACE.xs },
  square: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  // Same wash as the bet card's W/L/R/C chips — see signalTint.
  squareW: { backgroundColor: signalTint(colors.won, 0.094), borderColor: signalTint(colors.won, 0.333) },
  squareL: { backgroundColor: signalTint(colors.lost, 0.094), borderColor: signalTint(colors.lost, 0.333) },
  squareR: { backgroundColor: signalTint(colors.refund, 0.094), borderColor: signalTint(colors.refund, 0.333) },
  letter: { fontSize: SIZE.body, fontWeight: '700' },
}));

/** Cell strength ±1…±3 (`heatLevel`) → opacity suffix of the signal colour. */
const HEAT_ALPHA = ['44', '88', 'cc'] as const;

function Heatmap({ bets }: { bets: Bet[] }) {
  const { t } = useTranslation();
  // Today is in the key: the window ends today, and the screen lives past midnight.
  const today = toYmd(new Date());
  const columns = useMemo(() => calcHeatmap(bets), [bets, today]);
  if (!columns) return null;

  function cellColor(day: HeatDay) {
    const level = heatLevel(day);
    if (level === null) return colors.bgElevated;
    if (level > 0) return colors.won + HEAT_ALPHA[level - 1];
    if (level < 0) return colors.lost + HEAT_ALPHA[-level - 1];
    return colors.textMuted + '44';
  }

  return (
    <View style={hm.container}>
      <Text style={hm.title}>{t('dashboard.heatmap')}</Text>
      <View style={hm.grid}>
        {columns.map((col, wi) => (
          <View key={wi} style={hm.col}>
            {col.map((day, di) => (
              <View
                key={di}
                style={[hm.cell, { backgroundColor: cellColor(day) }]}
              />
            ))}
          </View>
        ))}
      </View>
      <View style={hm.legend}>
        <View style={[hm.legendCell, { backgroundColor: colors.lost + '88' }]} />
        <Text style={hm.legendText}>−</Text>
        <View style={[hm.legendCell, { backgroundColor: colors.bgElevated }]} />
        <Text style={hm.legendText}>0</Text>
        <View style={[hm.legendCell, { backgroundColor: colors.won + '88' }]} />
        <Text style={hm.legendText}>+</Text>
      </View>
    </View>
  );
}

const hm = themedStyles(() => ({
  container: {
    ...cardSurface,
    marginHorizontal: SPACE.lg, marginBottom: SPACE.md, padding: SPACE.lg,
  },
  title: { fontSize: SIZE.caption, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: SPACE.sm },
  grid: { flexDirection: 'row', gap: 3 },
  col: { gap: 3 },
  cell: { width: 16, height: 16, borderRadius: RADIUS.xs },
  legend: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, marginTop: SPACE.sm },
  legendCell: { width: 10, height: 10, borderRadius: RADIUS.xs },
  legendText: { fontSize: SIZE.micro, color: colors.textMuted },
}));

// ── Top card: period turnover + current bank ─────────────────────────────────

function TurnoverCard({ turnover, bank, betCount, activeDays, pendingCount, periodLabel, onBankPress }: {
  turnover: number; bank: number; betCount: number; activeDays: number;
  pendingCount: number; periodLabel: string; onBankPress: () => void;
}) {
  const fmt = useFormatMoney();
  const { t } = useTranslation();
  return (
    <View style={tc.card}>
      <View style={tc.topRow}>
        <View style={tc.left}>
          <Text style={tc.label}>{t('dashboard.turnover')} · {periodLabel}</Text>
          <Text style={tc.value} numberOfLines={1} adjustsFontSizeToFit>{fmt(turnover)}</Text>
        </View>
        <TouchableOpacity style={tc.bankBtn} onPress={onBankPress} activeOpacity={0.75}>
          <Text style={tc.bankLabel}>{t('nav.bankroll')} →</Text>
          <Text style={[tc.bankValue, { color: bank >= 0 ? colors.textPrimary : colors.lost }]} numberOfLines={1} adjustsFontSizeToFit>
            {fmt(bank)}
          </Text>
        </TouchableOpacity>
      </View>
      <View style={tc.metaRow}>
        <Text style={tc.meta}>{t('common.betsCount', { count: betCount })}</Text>
        <Text style={tc.metaDot}>·</Text>
        <Text style={tc.meta}>{t('dashboard.activeDays', { count: activeDays })}</Text>
        {pendingCount > 0 && (
          <>
            <Text style={tc.metaDot}>·</Text>
            <Text style={[tc.meta, { color: colors.pending }]}>{t('dashboard.pendingCount', { count: pendingCount })}</Text>
          </>
        )}
      </View>
    </View>
  );
}

const tc = themedStyles(() => ({
  card: {
    ...cardSurface, ...toneSurface('info'),
    padding: SPACE.lg, marginHorizontal: SPACE.lg, marginBottom: SPACE.md,
  },
  topRow: { flexDirection: 'row', alignItems: 'flex-start' },
  left: { flex: 1, marginRight: SPACE.md },
  label: { fontSize: SIZE.caption, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
  value: { fontSize: SIZE.display, fontWeight: '800', color: colors.textPrimary, marginTop: SPACE.xs },
  bankBtn: {
    minHeight: TOUCH, justifyContent: 'center',
    ...tileStyle, paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm,
    minWidth: 118, alignItems: 'flex-end',
  },
  bankLabel: { fontSize: SIZE.micro, color: colors.textMuted },
  bankValue: { fontSize: SIZE.lead, fontWeight: '700', marginTop: 3 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, marginTop: SPACE.md },
  meta: { fontSize: SIZE.caption, color: colors.textMuted },
  metaDot: { fontSize: SIZE.caption, color: colors.border },
}));

// ── Money in and out over the period ──────────────────────────────────────────

/**
 * Deposits against withdrawals for the chosen period (request from a phone):
 * whether, all told, more money went into the bookmaker than came out. A plus
 * is more taken out than put in. Reconciliations are neither (cashFlow, core).
 */
function CashFlowCard({ deposited, withdrawn, net, periodLabel }: {
  deposited: number; withdrawn: number; net: number; periodLabel: string;
}) {
  const fmt = useFormatMoney();
  const { t } = useTranslation();
  const netColor = net > 0 ? colors.won : net < 0 ? colors.lost : colors.textMuted;
  // A period without a single transfer says so, rather than three zeros.
  if (deposited === 0 && withdrawn === 0) {
    return (
      <View style={cf.card}>
        <Text style={cf.label}>{t('dashboard.cashFlow')} · {periodLabel}</Text>
        <Text style={cf.none}>{t('dashboard.cashNone')}</Text>
      </View>
    );
  }
  return (
    <View style={cf.card}>
      <Text style={cf.label}>{t('dashboard.cashFlow')} · {periodLabel}</Text>
      <View style={cf.row}>
        <View style={cf.cell}>
          <Text style={cf.cellLabel}>{t('bankroll.deposited')}</Text>
          <Text style={cf.value} numberOfLines={1} adjustsFontSizeToFit>{fmt(deposited)}</Text>
        </View>
        <View style={cf.cell}>
          <Text style={cf.cellLabel}>{t('bankroll.withdrawn')}</Text>
          <Text style={cf.value} numberOfLines={1} adjustsFontSizeToFit>{fmt(withdrawn)}</Text>
        </View>
        <View style={cf.cell}>
          <Text style={cf.cellLabel}>{t('dashboard.cashNet')}</Text>
          <Text style={[cf.value, cf.net, { color: netColor }]} numberOfLines={1} adjustsFontSizeToFit>
            {net > 0 ? '+' : ''}{fmt(net)}
          </Text>
        </View>
      </View>
      <Text style={cf.hint}>{t('dashboard.cashNetHint')}</Text>
    </View>
  );
}

const cf = themedStyles(() => ({
  card: {
    ...cardSurface,
    padding: SPACE.lg, marginHorizontal: SPACE.lg, marginBottom: SPACE.md,
  },
  label: { fontSize: SIZE.caption, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
  row: { flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.sm },
  cell: { flex: 1 },
  cellLabel: { fontSize: SIZE.micro, color: colors.textMuted },
  value: { ...numeric, fontSize: SIZE.body, fontWeight: '700', color: colors.textPrimary, marginTop: 3 },
  net: { fontSize: SIZE.lead },
  hint: { fontSize: SIZE.micro, color: colors.textMuted, marginTop: SPACE.sm },
  none: { fontSize: SIZE.caption, color: colors.textMuted, marginTop: SPACE.sm },
}));

// ── Main block: interactive per-day dashboard ────────────────────────────────

function DailyDashboardCard({ days, onExpand }: { days: DayStats[]; onExpand: () => void }) {
  const fmt = useFormatMoney();
  const { t } = useTranslation();
  const { goToBets } = useDrawer();
  const { width } = useWindowDimensions();
  const [selected, setSelected] = useState<number | null>(null);
  const summary = useMemo(() => summarizeDays(days), [days]);
  const sel = selected != null ? days[selected] ?? null : null;
  const chartW = width - 64; // card margins (16×2) + padding (16×2)

  return (
    <View style={dd.card}>
      <View style={dd.header}>
        <View style={{ flex: 1 }}>
          <Text style={dd.title}>{t('dashboard.dailyTitle')}</Text>
          <Text style={dd.subtitle}>{t('dashboard.dailySub', { count: days.length })}</Text>
        </View>
        <TouchableOpacity style={dd.expandBtn} onPress={onExpand} activeOpacity={0.75}>
          <Text style={dd.expandText}>⤢ {t('dashboard.expand')}</Text>
        </TouchableOpacity>
      </View>

      <View style={dd.chartWrap}>
        <DailyChart
          days={days}
          width={chartW}
          height={128}
          toggles={{ pnl: true, balance: false, cash: true }}
          selected={selected}
          onSelect={(i) => { haptic.selection(); setSelected(i === selected ? null : i); }}
          labelEvery={1}
        />
      </View>

      {/* Tapped day detail — the four numbers per day */}
      {sel ? (
        <View style={dd.detail}>
          <Text style={dd.detailDate}>
            {dayMonth(sel.date)}
            {` · ${sel.betCount > 0 ? t('common.betsShort', { count: sel.betCount }) : t('dashboard.noBetsShort')}`}
          </Text>
          <View style={dd.detailGrid}>
            <View style={dd.detailCell}>
              <Text style={dd.detailLabel}>{t('dashboard.turnover')}</Text>
              <Text style={dd.detailValue} numberOfLines={1} adjustsFontSizeToFit>{fmt(sel.turnover)}</Text>
            </View>
            <View style={dd.detailCell}>
              <Text style={dd.detailLabel}>{t('dashboard.won')}</Text>
              <Text style={[dd.detailValue, { color: SERIES.win }]} numberOfLines={1} adjustsFontSizeToFit>{fmt(sel.wonAmount)}</Text>
            </View>
            <View style={dd.detailCell}>
              <Text style={dd.detailLabel}>{t('dashboard.lost')}</Text>
              <Text style={[dd.detailValue, { color: SERIES.loss }]} numberOfLines={1} adjustsFontSizeToFit>{fmt(sel.lostAmount)}</Text>
            </View>
            <View style={dd.detailCell}>
              <Text style={dd.detailLabel}>{t('dashboard.profit')}</Text>
              <Text style={[dd.detailValue, { color: sel.pnl >= 0 ? SERIES.win : SERIES.loss }]}
                numberOfLines={1} adjustsFontSizeToFit>
                {sel.pnl >= 0 ? '+' : ''}{fmt(sel.pnl)}
              </Text>
            </View>
          </View>
          {sel.betCount > 0 && (
            <TouchableOpacity
              style={dd.detailLink}
              onPress={() => { haptic.selection(); goToBets({ date: sel.date }); }}
              activeOpacity={0.75}
            >
              <Text style={dd.detailLinkText}>{t('dashboard.showDayBets')}</Text>
            </TouchableOpacity>
          )}
          {(sel.deposits > 0 || sel.withdrawals > 0 || sel.adjustments !== 0) && (
            <Text style={dd.detailCash}>
              {[
                sel.deposits > 0 ? `${t('dashboard.deposit')} ${fmt(sel.deposits)}` : null,
                sel.withdrawals > 0 ? `${t('dashboard.withdrawal')} ${fmt(sel.withdrawals)}` : null,
                // Without this the balance steps on a reconciliation day and the
                // detail panel gives no reason why.
                sel.adjustments !== 0
                  ? `${t('dashboard.adjustment')} ${sel.adjustments > 0 ? '+' : '−'}${fmt(Math.abs(sel.adjustments))}`
                  : null,
              ].filter(Boolean).join(' · ')}
            </Text>
          )}
        </View>
      ) : (
        <Text style={dd.hint}>{t('dashboard.tapDayHint')}</Text>
      )}

      <ChartLegend toggles={{ pnl: true, balance: false, cash: true }} />

      {/* Context strip for the visible window */}
      <View style={dd.summaryRow}>
        <View style={dd.sumCell}>
          <Text style={dd.sumLabel}>{t('dashboard.profit')}</Text>
          <Text style={[dd.sumValue, { color: summary.pnl >= 0 ? SERIES.win : SERIES.loss }]}>
            {summary.pnl >= 0 ? '+' : ''}{fmt(summary.pnl)}
          </Text>
        </View>
        <View style={dd.sumCell}>
          <Text style={dd.sumLabel}>{t('dashboard.bestDay')}</Text>
          <Text style={[dd.sumValue, {
            color: !summary.bestDay ? colors.textMuted
              : summary.bestDay.pnl >= 0 ? SERIES.win : SERIES.loss,
          }]}>
            {summary.bestDay
              ? `${summary.bestDay.pnl >= 0 ? '+' : ''}${fmt(summary.bestDay.pnl)}`
              : '—'}
          </Text>
        </View>
        <View style={dd.sumCell}>
          <Text style={dd.sumLabel}>{t('dashboard.withBets')}</Text>
          <Text style={dd.sumValue}>{summary.activeDays}/{days.length}</Text>
        </View>
      </View>
    </View>
  );
}

const dd = themedStyles(() => ({
  card: {
    ...cardSurface, ...toneSurface('profit'),
    padding: SPACE.lg, marginHorizontal: SPACE.lg, marginBottom: SPACE.md,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: SPACE.md },
  title: { fontSize: SIZE.lead, fontWeight: '700', color: colors.textPrimary },
  subtitle: { fontSize: SIZE.caption, color: colors.textMuted, marginTop: 2 },
  expandBtn: {
    minHeight: TOUCH, justifyContent: 'center',
    paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xs, borderRadius: RADIUS.sm,
    backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.purple + '66',
  },
  expandText: { fontSize: SIZE.caption, color: colors.purpleText, fontWeight: '700' },
  chartWrap: { alignItems: 'center' },
  hint: { fontSize: SIZE.caption, color: colors.textMuted, marginTop: SPACE.md, textAlign: 'center' },
  detail: { ...tileStyle, marginTop: SPACE.md },
  detailDate: { fontSize: SIZE.caption, fontWeight: '700', color: colors.textPrimary, marginBottom: SPACE.sm },
  detailGrid: { flexDirection: 'row', gap: SPACE.sm },
  detailCell: { flex: 1 },
  detailLabel: { fontSize: SIZE.micro, color: colors.textMuted },
  detailValue: { ...numeric, fontSize: SIZE.body, fontWeight: '700', color: colors.textPrimary, marginTop: 2 },
  detailCash: { fontSize: SIZE.micro, color: colors.textMuted, marginTop: SPACE.sm },
  detailLink: {
    minHeight: TOUCH, justifyContent: 'center',
    marginTop: SPACE.sm, paddingVertical: SPACE.sm, borderRadius: RADIUS.sm, alignItems: 'center',
    backgroundColor: colors.purpleDim, borderWidth: 1, borderColor: colors.purple + '66',
  },
  detailLinkText: { fontSize: SIZE.caption, color: colors.purpleText, fontWeight: '700' },
  summaryRow: {
    flexDirection: 'row', marginTop: SPACE.md, paddingTop: SPACE.md,
    borderTopWidth: 1, borderTopColor: colors.border,
  },
  sumCell: { flex: 1 },
  sumLabel: { fontSize: SIZE.micro, color: colors.textMuted },
  sumValue: { fontSize: SIZE.body, fontWeight: '700', color: colors.textPrimary, marginTop: 3 },
}));

export function DashboardScreen() {
  const bottomPad = useBottomPad();
  const navigation = useNavigation<Nav>();
  const bets = useBetsStore((s) => s.bets);
  const settings = useBetsStore((s) => s.settings);
  const tiltThreshold = useBetsStore((s) => effectiveTiltThreshold(s.settings));
  // A switched-off strategy is not shown as the plan; its numbers are the plan's (strategyPlan).
  const strategy = activeStrategy(settings);
  const strategyNums = useMemo(() => (strategy ? strategyPlan(strategy) : undefined), [strategy]);
  const bankroll = useBetsStore((s) => s.bankroll);
  const fmtOdds = useFormatOddsRange(); // the strategy's range
  const oddsFormat = useOddsFormat();
  const { t } = useTranslation();
  const [period, setPeriod] = useState<Period>('all');
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [tiltDismissed, setTiltDismissed] = useState(false);
  const prevInTilt = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem('@sharklog/tilt_dismiss_date').then((saved) => {
      const today = toYmd(new Date());
      if (saved === today) setTiltDismissed(true);
    });
  }, []);

  const filteredBets = useMemo(() => betsAfter(bets, periodCutoff(period)), [bets, period]);

  // Per-day series drives the main dashboard. Running totals always span the full
  // history, so a 10-day window still shows the true balance.
  const fullDays = useMemo(
    () => calcDailyBreakdown(bets, bankroll.transactions),
    [bets, bankroll.transactions],
  );
  const last10 = useMemo(
    () => calcDailyBreakdown(bets, bankroll.transactions, { days: 10 }),
    [bets, bankroll.transactions],
  );
  const periodDays = useMemo(() => {
    if (period === 'all') return fullDays;
    const n = period === '7d' ? 7 : 30;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - (n - 1));
    const from = toYmd(cutoff);
    return fullDays.filter((d) => d.date >= from);
  }, [fullDays, period]);
  const periodSummary = useMemo(() => summarizeDays(periodDays), [periodDays]);
  // Cap the expanded view: one tappable column per day, so years of history would
  // render hundreds of 1px columns and stall the modal.
  const expandedDays = useMemo(() => fullDays.slice(-365), [fullDays]);

  const stats = useMemo(() => calcDashboard(filteredBets), [filteredBets]);
  // Tilt is an all-time discipline signal; compute the streak from the same (all-bets)
  // dataset the banner is gated on, so the displayed count always matches `inTilt`.
  const allTimeStats = useMemo(
    () => (period === 'all' ? stats : calcDashboard(bets)),
    [period, stats, bets],
  );
  const inTilt = useMemo(
    () => isInTilt(bets, tiltThreshold),
    [bets, tiltThreshold],
  );

  useEffect(() => {
    if (inTilt && !prevInTilt.current) {
      haptic.warning();
      // Reset dismiss when a new tilt session starts
      setTiltDismissed(false);
      AsyncStorage.removeItem('@sharklog/tilt_dismiss_date');
    }
    prevInTilt.current = inTilt;
  }, [inTilt]);

  function dismissTilt() {
    haptic.selection();
    const today = toYmd(new Date());
    AsyncStorage.setItem('@sharklog/tilt_dismiss_date', today);
    setTiltDismissed(true);
  }

  // The bank — the same number the Bankroll and Bets screens show. Read off the
  // last day of the daily series it was lower: that series skips a bet whose
  // date it cannot place (an older CSV import kept "05.11.2025" as typed), so
  // one such won bet took its whole P&L off the dashboard's bank.
  const bankTotal = useMemo(() => currentBank(bankroll.transactions, bets), [bankroll.transactions, bets]);

  // Deposits against withdrawals over the period. Today is in the key: the
  // window ends today, and the screen lives past midnight. Not shown to a
  // book that never recorded a deposit or a withdrawal.
  const today = toYmd(new Date());
  const flow = useMemo(
    () => cashFlow(bankroll.transactions, periodCutoff(period)),
    [bankroll.transactions, period, today],
  );
  const hasTransfers = useMemo(
    () => bankroll.transactions.some((tx) => tx.type === 'deposit' || tx.type === 'withdrawal'),
    [bankroll.transactions],
  );
  const periodLabel = t(PERIOD_OPTIONS.find((p) => p.key === period)?.label ?? '');

  // The 5 most recently ENTERED bets, newest first — once per change of the
  // bets, not on every render (a period toggle, an expanded chart).
  const last5 = useMemo(() => newestEntered(filteredBets, 5), [filteredBets]);

  return (
    <View style={styles.flex}>
      {/* Pinned, like every other drawer screen: the hamburger is the only way
          into the menu, and it must not scroll off the top of the page. */}
      <ScreenHeader
        title={t('nav.dashboard')}
        subtitle={new Date().toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long' })}
      />
    <ScrollView keyboardShouldPersistTaps="handled" style={styles.container} contentContainerStyle={{ paddingBottom: bottomPad }} showsVerticalScrollIndicator={false}>

      {strategy && strategyNums && (
        <TouchableOpacity
          style={styles.strategyBadge}
          onPress={() => { haptic.selection(); navigation.navigate('StrategyBuilder'); }}
          activeOpacity={0.8}
        >
          <Text style={styles.strategyIcon}>🎯</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.strategyName}>{t('dashboard.strategyLine', { name: strategyName(t, strategy) })}</Text>
            <Text style={styles.strategySub}>
              {t('dashboard.strategySub', {
                perDay: strategyNums.betsPerDay,
                pct: strategyNums.stakePercent,
                min: fmtOdds(strategyNums.oddsMin),
                max: fmtOdds(strategyNums.oddsMax),
              })}
            </Text>
          </View>
          <Text style={styles.strategyArrow}>→</Text>
        </TouchableOpacity>
      )}

      <View style={styles.periodRow}>
        {PERIOD_OPTIONS.map((p) => (
          <TouchableOpacity
            key={p.key}
            style={[styles.periodBtn, period === p.key && styles.periodBtnActive]}
            onPress={() => { haptic.selection(); setPeriod(p.key); }}
          >
            <Text style={[styles.periodText, period === p.key && styles.periodTextActive]}>
              {t(p.label)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {inTilt && !tiltDismissed && (
        <View style={styles.tiltAlert}>
          <Text style={styles.tiltIcon}>🔥</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.tiltTitle}>{t('bet.tiltTitle')}</Text>
            <Text style={styles.tiltSub}>
              {t('discipline.tiltStreak', { count: allTimeStats.currentStreak.count })}
            </Text>
          </View>
          <TouchableOpacity onPress={dismissTilt} hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }}>
            <Text style={styles.tiltDismiss}>✕</Text>
          </TouchableOpacity>
        </View>
      )}

      <TurnoverCard
        turnover={periodSummary.turnover}
        bank={bankTotal}
        betCount={periodSummary.betCount}
        activeDays={periodSummary.activeDays}
        pendingCount={stats.pendingCount}
        periodLabel={periodLabel}
        onBankPress={() => { haptic.selection(); navigation.navigate('Bankroll'); }}
      />

      {hasTransfers && (
        <CashFlowCard deposited={flow.deposited} withdrawn={flow.withdrawn} net={flow.net} periodLabel={periodLabel} />
      )}

      <DailyDashboardCard days={last10} onExpand={() => { haptic.selection(); setExpanded(true); }} />

      <WLStrip bets={filteredBets} />

      {/* Heatmap — collapsible */}
      <TouchableOpacity
        style={styles.heatmapToggle}
        onPress={() => setShowHeatmap((v) => !v)}
        activeOpacity={0.7}
      >
        <Text style={styles.heatmapToggleText}>{t('dashboard.heatmap')}</Text>
        <Text style={styles.heatmapToggleChevron}>{showHeatmap ? '▲' : '▼'}</Text>
      </TouchableOpacity>
      {showHeatmap && <Heatmap bets={filteredBets} />}

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{t('dashboard.recentBets')}</Text>
        {last5.length === 0 ? (
          <Text style={styles.emptyText}>{t('bet.noBetsYet')}</Text>
        ) : (
          last5.map((bet) => (
            <TouchableOpacity
              key={bet.id}
              style={styles.recentBet}
              onPress={() => navigation.navigate('AddBet', { betId: bet.id })}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.recentEvent} numberOfLines={1}>{displayEvent(bet.event)}</Text>
                <Text style={styles.recentPick}>{pickLabel(t, bet.pick)} · {oddsBadge(bet.odds, oddsFormat)}</Text>
              </View>
              <View style={[
                styles.recentStatus,
                { backgroundColor:
                    bet.status === 'won' ? colors.won + '22' :
                    bet.status === 'lost' ? colors.lost + '22' :
                    colors.pending + '22'
                }
              ]}>
                <Text style={{
                  color: bet.status === 'won' ? colors.won : bet.status === 'lost' ? colors.lost : colors.pending,
                  fontSize: SIZE.caption, fontWeight: '600',
                }}>
                  {bet.status === 'won' ? 'W' : bet.status === 'lost' ? 'L' : bet.status === 'refund' ? 'R' : bet.status === 'cashout' ? 'C' : '?'}
                </Text>
              </View>
            </TouchableOpacity>
          ))
        )}
      </View>

      <ResponsibleGamblingBanner />
    </ScrollView>
    <ExpandedDashboard visible={expanded} days={expandedDays} onClose={() => setExpanded(false)} />
    <Coachmark
      storageKey="@sharklog/tip_dashboard_seen"
      title={t('nav.dashboard')}
      body={t('dashboard.tipBody')}
      position="bottom"
    />
    </View>
  );
}

const styles = themedStyles(() => ({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: colors.bg },
  strategyBadge: {
    minHeight: TOUCH,
    flexDirection: 'row', alignItems: 'center', gap: SPACE.sm,
    marginHorizontal: SPACE.lg, marginBottom: SPACE.md, padding: SPACE.md,
    backgroundColor: colors.purple + '14', borderRadius: RADIUS.sm,
    borderWidth: 1, borderColor: colors.purple + '44',
  },
  strategyIcon: { fontSize: GLYPH.lg },
  strategyName: { fontSize: SIZE.body, fontWeight: '700', color: colors.textPrimary },
  strategySub: { fontSize: SIZE.caption, color: colors.textSecondary, marginTop: 2 },
  strategyArrow: { fontSize: GLYPH.md, color: colors.textMuted },
  periodRow: {
    flexDirection: 'row',
    paddingHorizontal: SPACE.lg,
    gap: SPACE.sm,
    marginBottom: SPACE.md,
  },
  periodBtn: {
    minHeight: TOUCH, justifyContent: 'center',
    flex: 1,
    paddingVertical: SPACE.sm,
    borderRadius: RADIUS.sm,
    backgroundColor: colors.bgCard,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  periodBtnActive: {
    backgroundColor: colors.purple,
    borderColor: colors.purple,
  },
  periodText: { fontSize: SIZE.caption, fontWeight: '600', color: colors.textSecondary },
  periodTextActive: { color: '#fff' },
  tiltAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    margin: SPACE.lg,
    marginTop: 0,
    padding: SPACE.md,
    backgroundColor: colors.lost + '18',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: colors.lost + '55',
  },
  tiltIcon: { fontSize: GLYPH.xl },
  tiltTitle: { fontSize: SIZE.lead, fontWeight: '700', color: colors.lost },
  tiltSub: { fontSize: SIZE.caption, color: colors.textSecondary, marginTop: 3 },
  tiltDismiss: { fontSize: SIZE.lead, color: colors.textMuted, paddingLeft: SPACE.sm },
  section: { paddingHorizontal: SPACE.lg, marginBottom: SPACE.lg },
  sectionTitle: { fontSize: SIZE.lead, fontWeight: '700', color: colors.textPrimary },
  emptyText: { fontSize: SIZE.body, color: colors.textMuted },
  recentBet: {
    minHeight: TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgCard,
    borderRadius: RADIUS.sm,
    padding: SPACE.md,
    marginBottom: SPACE.xs,
    borderWidth: 1,
    borderColor: colors.border,
  },
  recentEvent: { fontSize: SIZE.body, fontWeight: '600', color: colors.textPrimary },
  recentPick: { fontSize: SIZE.caption, color: colors.textSecondary, marginTop: 2 },
  recentStatus: {
    width: 28, height: 28, borderRadius: RADIUS.sm,
    alignItems: 'center', justifyContent: 'center',
  },
  heatmapToggle: {
    minHeight: TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: SPACE.lg,
    marginBottom: SPACE.sm,
    paddingVertical: SPACE.sm,
    paddingHorizontal: SPACE.md,
    backgroundColor: colors.bgCard,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  heatmapToggleText: { fontSize: SIZE.body, fontWeight: '600', color: colors.textSecondary },
  heatmapToggleChevron: { fontSize: GLYPH.sm, color: colors.textMuted },
}));
