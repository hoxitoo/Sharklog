import React, { useState, useEffect, useMemo } from 'react';
import { cardSurface } from '../../components/Card';
import { SPACE, RADIUS, hitSlopFor } from '../../theme/layout';
import { View, TouchableOpacity } from 'react-native';
import { AppText as Text, AppTextInput as TextInput } from '../../components/AppText';
import type { Bet } from '@sharklog/core';
import { parseMoneyInput, betPnl, expressLegs } from '@sharklog/core';
import { sportLabel, betTypeLabel, pickLabel, displayEvent } from '../../utils/labels';
import { useFormatMoney, useCurrencySymbol } from '../../utils/useFormatMoney';
import { useOddsFormat } from '../../utils/useOdds';
import { oddsBadge } from '../../utils/oddsField';
import { bankSharesFor, formatBankShare } from '../../utils/bankShares';
import { colors, signalInk, signalTint } from '../../theme/colors';
import { numeric, SIZE } from '../../theme/typography';
import { StatusBadge, STATUS_COLORS } from '../../components/StatusBadge';
import { useBetsStore } from '../../store/betsStore';
import { haptic } from '../../utils/haptics';
import { useTranslation } from 'react-i18next';
import { themedStyles } from '../../theme/themed';

// Both rows sit their controls a gap apart, so each may claim at most half of
// it sideways — otherwise the right edge of "W" would fire "L".
const CHIP_SLOP = hitSlopFor({ width: 36, height: 28 }, { maxHorizontal: SPACE.sm / 2 });
const CASHOUT_SLOP = hitSlopFor(36, { maxHorizontal: SPACE.sm / 2 });
// The legs toggle is a short line of text: tall enough to hit, no wider.
const LEGS_SLOP = hitSlopFor({ width: 96, height: 18 }, { maxHorizontal: 0 });

interface Props {
  bet: Bet;
  /** A tap opens the action wheel — editing is one of its wedges, not the default. */
  onPress: (bet: Bet) => void;
  /**
   * Whether this card shows the inline cashout field. Owned by the parent so
   * that two cards can never be left open at once: opening one closes the other
   * by construction, rather than by each card watching the other.
   */
  cashoutOpen?: boolean;
  onRequestCashout?: () => void;
  onCloseCashout?: () => void;
}

export const BetCard = React.memo(function BetCard({
  bet, onPress, cashoutOpen = false, onRequestCashout, onCloseCashout,
}: Props) {
  const updateBet = useBetsStore((s) => s.updateBet);
  // How far this bet moved the bank, in percent (`calcBankShares` in core).
  // Over the WHOLE history — the bank a bet was placed against does not depend
  // on the filter on screen. A number, so only this card re-renders when it
  // changes; the list is computed once per write (utils/bankShares).
  const bankShare = useBetsStore((s) => bankSharesFor(s.bets, s.bankroll.transactions).get(bet.id));
  const { t } = useTranslation();
  // Through the hook, not formatMoney: the card is the one place every amount
  // is on screen at once, and it ignored the «Округлять суммы» setting.
  const fmt = useFormatMoney();
  const currency = useCurrencySymbol();
  const oddsFormat = useOddsFormat();
  // Inline cashout entry: the amount is typed here rather than in the full editor.
  const [cashoutText, setCashoutText] = useState('');
  // An accumulator's events, opened on the card itself (request from a phone):
  // who each leg backs and at what odds, without going into the editor. The
  // card's own tap stays the action wheel, as on every other card.
  const legs = useMemo(() => expressLegs(bet), [bet.betType, bet.event, bet.pick]);
  const [legsOpen, setLegsOpen] = useState(false);
  const toggleLegs = () => { haptic.selection(); setLegsOpen((v) => !v); };
  const legsLabel = legsOpen ? t('common.collapse') : t('bet.legsCount', { count: legs.length });
  // Read aloud: what the toggle does, without the ▾ glyph.
  const legsAction = legsOpen ? t('common.collapse') : t('bet.legsShow');

  // The parent can close this field without the card being told (opening the
  // cashout on another card closes this one), so the typed amount is cleared by
  // watching the flag rather than inside the close handler. Otherwise reopening
  // the card showed a stale sum, autofocused, one tap from being recorded.
  useEffect(() => {
    if (!cashoutOpen) setCashoutText('');
  }, [cashoutOpen]);

  function closeCashout() {
    onCloseCashout?.();
  }

  function confirmCashout() {
    const amount = parseMoneyInput(cashoutText);
    if (amount <= 0) { haptic.error(); return; }
    haptic.success();
    updateBet(bet.id, { status: 'cashout', cashoutAmount: amount });
    closeCashout();
  }

  // Through betPnl, like every other P&L in the app — the percent below is
  // computed from it, and the two must never disagree.
  const pnl = betPnl(bet);
  const share = bankShare != null ? formatBankShare(bankShare) : null;

  function handleQuickResult(status: 'won' | 'lost' | 'refund' | 'cashout') {
    if (status === 'won') haptic.success();
    else if (status === 'lost') haptic.error();
    else haptic.warning();
    updateBet(bet.id, { status });
  }

  const accent = STATUS_COLORS[bet.status];
  const tournament = bet.tournament?.trim();

  return (
    <TouchableOpacity
      style={styles.card}
      // While entering a cashout amount, don't let a stray tap on the card body
      // navigate to the editor and discard the in-progress input.
      onPress={cashoutOpen ? undefined : () => onPress(bet)}
      activeOpacity={cashoutOpen ? 1 : 0.8}
      // On iOS the card is one element to VoiceOver and hides the toggle
      // inside it: the legs are an action of the card there.
      {...(legs.length > 0 ? {
        accessibilityActions: [{ name: 'legs', label: legsAction }],
        onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => {
          if (e.nativeEvent.actionName === 'legs') toggleLegs();
        },
      } : {})}
    >
      {/* The right edge carries the outcome — green won, red lost, amber pending,
          violet refund/cashout — so a scroll reads without stopping at the badge.
          Drawn as a piece of the card's own outline, round the right-hand
          corners, not as a bar: bars on cards stacked one under another lined
          up into one coloured stripe down the screen, and the eye stopped
          seeing where one card ended. */}
      <View pointerEvents="none" style={[styles.edge, { borderColor: accent }]} />

      <View style={styles.row}>
        <View style={styles.left}>
          {/* The league between the sport and the market — «Хоккей · NHL ·
              Исход (1X2)» — a step brighter than the line, so NHL, KHL or BLAST
              reads at a glance (request from a phone). Two lines at most: a
              name the user typed can be any length. */}
          <Text style={styles.sport} numberOfLines={2}>
            {(bet.sport === 'other' && bet.customSport) || sportLabel(t, bet.sport)}
            {tournament ? <>{' · '}<Text style={styles.tournament}>{tournament}</Text></> : null}
            {' · '}{(bet.betType === 'other' && bet.customBetType) || betTypeLabel(t, bet.betType)}
          </Text>
          {/* Open only while there are legs: an express edited into a single
              while it was open would otherwise lose its event and pick lines. */}
          {legsOpen && legs.length > 0 ? (
            legs.map((leg, i) => {
              const price = leg.odds ? Number(leg.odds) : NaN;
              return (
                <View key={i} style={[styles.leg, i > 0 && styles.legNext]}>
                  <Text style={styles.legEvent} numberOfLines={2}>{i + 1}. {leg.event}</Text>
                  <View style={styles.legLine}>
                    <Text style={styles.legPick} numberOfLines={1}>{leg.pick ? pickLabel(t, leg.pick) : '—'}</Text>
                    {price > 1 ? <Text style={styles.legOdds}>{oddsBadge(price, oddsFormat)}</Text> : null}
                  </View>
                </View>
              );
            })
          ) : (
            <>
              <Text style={styles.event} numberOfLines={1}>{displayEvent(bet.event)}</Text>
              <Text style={styles.pick} numberOfLines={legs.length > 0 ? 1 : undefined}>{pickLabel(t, bet.pick)}</Text>
            </>
          )}
          {legs.length > 0 && (
            <TouchableOpacity
              style={styles.legsToggle}
              hitSlop={LEGS_SLOP}
              onPress={toggleLegs}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={legsAction}
              accessibilityState={{ expanded: legsOpen }}
            >
              <Text style={styles.legsToggleText}>{legsLabel} {legsOpen ? '▴' : '▾'}</Text>
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.right}>
          <Text style={styles.odds}>{oddsBadge(bet.odds, oddsFormat)}</Text>
          <Text style={styles.stake}>{fmt(bet.stake)}</Text>
          {pnl !== 0 && (
            <Text style={[styles.pnl, { color: pnl >= 0 ? colors.won : colors.lost }]}>
              {pnl >= 0 ? '+' : ''}{fmt(pnl)}
            </Text>
          )}
          {pnl !== 0 && share && (
            <Text style={[styles.share, { color: pnl >= 0 ? colors.won : colors.lost }]}>
              {t('bet.bankShare', { pct: share })}
            </Text>
          )}
          {bet.status === 'cashout' && bet.cashoutAmount != null && (
            <Text style={styles.cashoutAmt}>
              {t('bet.cashoutLine', { amount: fmt(bet.cashoutAmount) })}
            </Text>
          )}
        </View>
      </View>

      <View style={styles.footer}>
        <StatusBadge status={bet.status} />
        {bet.isFreebet && (
          <View style={styles.freebetBadge}>
            <Text style={styles.freebetBadgeText}>🎁 {t('bet.freebet')}</Text>
          </View>
        )}
        <Text style={styles.date}>{bet.date} {bet.time}</Text>
        {bet.bookmaker ? (
          <View style={styles.bkBadge}>
            <Text style={styles.bkText}>{bet.bookmaker}</Text>
          </View>
        ) : null}
      </View>

      {bet.status === 'pending' && !cashoutOpen && (
        <View style={styles.quickResultRow}>
          <TouchableOpacity
            style={[styles.resultChip, styles.chipWon]}
            hitSlop={CHIP_SLOP}
            onPress={() => handleQuickResult('won')}
            activeOpacity={0.75}
          >
            <Text style={[styles.chipText, { color: signalInk(colors.won) }]}>W</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.resultChip, styles.chipLost]}
            hitSlop={CHIP_SLOP}
            onPress={() => handleQuickResult('lost')}
            activeOpacity={0.75}
          >
            <Text style={[styles.chipText, { color: signalInk(colors.lost) }]}>L</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.resultChip, styles.chipRefund]}
            hitSlop={CHIP_SLOP}
            onPress={() => handleQuickResult('refund')}
            activeOpacity={0.75}
          >
            <Text style={[styles.chipText, { color: signalInk(colors.refund) }]}>R</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.resultChip, styles.chipRefund]}
            hitSlop={CHIP_SLOP}
            onPress={() => { haptic.selection(); onRequestCashout?.(); }}
            activeOpacity={0.75}
          >
            <Text style={[styles.chipText, { color: signalInk(colors.refund) }]}>C</Text>
          </TouchableOpacity>
        </View>
      )}

      {cashoutOpen && (
        <View style={styles.cashoutRow}>
          <TextInput
            style={styles.cashoutInput}
            placeholder={t('bet.cashoutPrompt', { currency })}
            placeholderTextColor={colors.textMuted}
            value={cashoutText}
            onChangeText={setCashoutText}
            keyboardType="numeric"
            autoFocus
            returnKeyType="done"
            onSubmitEditing={confirmCashout}
          />
          <TouchableOpacity
            style={[styles.cashoutBtn, styles.cashoutConfirm]}
              hitSlop={CASHOUT_SLOP}
            onPress={confirmCashout}
            activeOpacity={0.75}
          >
            <Text style={[styles.cashoutBtnText, { color: colors.won }]}>✓</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.cashoutBtn, styles.cashoutCancel]}
              hitSlop={CASHOUT_SLOP}
            onPress={() => { haptic.selection(); closeCashout(); }}
            activeOpacity={0.75}
          >
            <Text style={[styles.cashoutBtnText, { color: colors.textMuted }]}>✕</Text>
          </TouchableOpacity>
        </View>
      )}

      {bet.notes ? (
        <Text style={styles.notes} numberOfLines={1}>{bet.notes}</Text>
      ) : null}
    </TouchableOpacity>
  );
});

/** How far the status outline runs along the top and bottom edges, from the right. */
const EDGE_REACH = 72;
/** Thicker than the 1 px card border it replaces, so the colour reads at a glance. */
const EDGE_LINE = 2;

const styles = themedStyles(() => ({
  card: {
    ...cardSurface,
    padding: SPACE.lg,
    marginHorizontal: SPACE.lg,
    marginBottom: SPACE.md,
  },
  edge: {
    position: 'absolute',
    // Laid over the card's 1 px border, so on this stretch the coloured line
    // IS the outline. Same radius as the card: change the card and this follows.
    top: -1, right: -1, bottom: -1, width: EDGE_REACH,
    borderTopWidth: EDGE_LINE, borderRightWidth: EDGE_LINE, borderBottomWidth: EDGE_LINE, borderLeftWidth: 0,
    borderTopRightRadius: RADIUS.lg, borderBottomRightRadius: RADIUS.lg,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  left: { flex: 1, marginRight: SPACE.md },
  right: { alignItems: 'flex-end' },
  sport: { fontSize: SIZE.caption, color: colors.textMuted, marginBottom: 2 },
  // Nested in the line above: its own weight, or AppText draws it regular.
  tournament: { fontSize: SIZE.caption, fontWeight: '600', color: colors.textSecondary },
  event: { fontSize: SIZE.lead, fontWeight: '600', color: colors.textPrimary, marginBottom: 2 },
  pick: { fontSize: SIZE.body, color: colors.accent },
  leg: { paddingVertical: 2 },
  legNext: { marginTop: SPACE.xs, paddingTop: SPACE.xs, borderTopWidth: 1, borderTopColor: colors.border },
  legEvent: { fontSize: SIZE.body, fontWeight: '600', color: colors.textPrimary },
  legLine: { flexDirection: 'row', alignItems: 'baseline', gap: SPACE.sm, marginTop: 1 },
  legPick: { flexShrink: 1, fontSize: SIZE.caption, color: colors.accent },
  legOdds: { ...numeric, fontSize: SIZE.caption, fontWeight: '600', color: colors.textSecondary },
  legsToggle: { alignSelf: 'flex-start', marginTop: SPACE.xs, paddingVertical: 2 },
  legsToggleText: { fontSize: SIZE.caption, fontWeight: '600', color: colors.purpleText },
  odds: { ...numeric, fontSize: SIZE.title, fontWeight: '700', color: colors.textPrimary },
  stake: { ...numeric, fontSize: SIZE.body, color: colors.textSecondary, marginTop: 2 },
  pnl: { ...numeric, fontSize: SIZE.body, fontWeight: '600', marginTop: 2 },
  // Secondary to the amount: same colour, smaller, a step quieter.
  share: { ...numeric, fontSize: SIZE.caption, fontWeight: '500', marginTop: 1, opacity: 0.8 },
  footer: { flexDirection: 'row', alignItems: 'center', marginTop: SPACE.sm, gap: SPACE.sm },
  date: { fontSize: SIZE.caption, color: colors.textMuted, flex: 1 },
  bkBadge: {
    backgroundColor: colors.bgElevated,
    paddingHorizontal: SPACE.xs,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bkText: { fontSize: SIZE.micro, color: colors.textMuted },
  quickResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    // 36 wide + 8 of gap = the full 44 target, with no overlap between chips.
    gap: SPACE.sm,
    marginTop: SPACE.sm,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  resultChip: {
    width: 36,
    height: 28,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  chipWon: { backgroundColor: signalTint(colors.won, 0.094), borderColor: signalTint(colors.won, 0.333) },
  chipLost: { backgroundColor: signalTint(colors.lost, 0.094), borderColor: signalTint(colors.lost, 0.333) },
  chipRefund: { backgroundColor: signalTint(colors.refund, 0.094), borderColor: signalTint(colors.refund, 0.333) },
  chipText: { fontSize: SIZE.body, fontWeight: '700' },
  cashoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    marginTop: SPACE.sm,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  cashoutInput: {
    flex: 1,
    height: 36,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.refund + '55',
    color: colors.textPrimary,
    fontSize: SIZE.body,
  },
  cashoutBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  cashoutConfirm: { backgroundColor: signalTint(colors.won, 0.094), borderColor: signalTint(colors.won, 0.333) },
  cashoutCancel: { backgroundColor: colors.bgElevated, borderColor: colors.border },
  cashoutBtnText: { fontSize: SIZE.lead, fontWeight: '700' },
  notes: { fontSize: SIZE.caption, color: colors.textMuted, marginTop: SPACE.xs, fontStyle: 'italic' },
  cashoutAmt: { ...numeric, fontSize: SIZE.caption, color: colors.refund, marginTop: 1 },
  freebetBadge: {
    backgroundColor: colors.accent + '1A',
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.xs,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: colors.accent + '44',
  },
  freebetBadgeText: { fontSize: SIZE.micro, color: colors.accent, fontWeight: '600' },
}));
