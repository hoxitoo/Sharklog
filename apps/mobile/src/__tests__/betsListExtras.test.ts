import { readFileSync } from 'fs';
import { join } from 'path';

/*
 * Requests from a phone (2026-11-30): an accumulator's events opened on the
 * card itself, deposits against withdrawals on the dashboard, the sport in the
 * bets filter and a × in the search fields. The logic is tested where it lives
 * (core expressLegs / cashFlow, utils/betsQuery); these hold the wiring.
 */
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const card = read('screens/BetsScreen/BetCard.tsx');
const form = read('screens/AddBetScreen/index.tsx');
const dashboard = read('screens/DashboardScreen/index.tsx');
const list = read('screens/BetsScreen/index.tsx');
const filter = read('screens/BetsFilterScreen/index.tsx');

describe('an accumulator on the card', () => {
  it('opens its events in place — the card\'s own tap stays the action wheel', () => {
    expect(card).toContain('const legs = useMemo(() => expressLegs(bet)');
    expect(card).toMatch(/\{legsOpen && legs\.length > 0 \? \(\s*legs\.map\(/);
    expect(card).toMatch(/onPress=\{toggleLegs\}[\s\S]*?accessibilityState=\{\{ expanded: legsOpen \}\}/);
    expect(card).toContain('onPress={cashoutOpen ? undefined : () => onPress(bet)}');
    // VoiceOver sees the card as one element: the legs are its action there.
    expect(card).toContain("accessibilityActions: [{ name: 'legs', label: legsLabel }]");
  });

  it('is read by one function on the card and in the bet form', () => {
    expect(form).toContain('const stored = expressLegs(source);');
    expect(form).not.toMatch(/source\.event\.split\(' \/ '\)/);
  });
});

describe('the dashboard', () => {
  it('shows deposits against withdrawals for the chosen period', () => {
    expect(dashboard).toContain('cashFlow(bankroll.transactions, periodCutoff(period))');
    expect(dashboard).toMatch(/\{hasTransfers && \(\s*<CashFlowCard deposited=\{flow\.deposited\} withdrawn=\{flow\.withdrawn\} net=\{flow\.net\}/);
  });
});

describe('the bets filter and search', () => {
  it('offers the sports in the bets, named as the team badge names them', () => {
    expect(filter).toContain('const sports = useMemo(() => betsSports(bets), [bets]);');
    expect(filter).toContain("{key ? sportKeyLabel(t, key) : t('filters.anyM')}");
    // The chip above the list names it the same way.
    expect(list).toContain('(key) => sportKeyLabel(t, key)');
  });

  it('clears the search and the filter\'s names with a ×', () => {
    expect(list).toMatch(/<ClearableInput\s+ref=\{setSearchRef\}/);
    expect(filter.match(/<ClearableInput\b/g)?.length).toBe(2);
  });
});
