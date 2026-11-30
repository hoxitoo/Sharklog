import { useMemo, useState } from 'react';
import { View, ScrollView, TouchableOpacity, KeyboardAvoidingView, Platform } from 'react-native';
import { AppText as Text, AppTextInput as TextInput } from '../../components/AppText';
import { ClearableInput } from '../../components/ClearableInput';
import { useNavigation } from '@react-navigation/native';
import { useBetsStore } from '../../store/betsStore';
import { useBetsQuery } from '../../components/BetsQueryContext';
import { DateField } from '../../components/DateField';
import { Field, inputStyle } from '../../components/FormField';
import { EMPTY_BETS_QUERY, betsVocabulary, betsSports, suggest, countBetsQuery, type BetsQuery } from '../../utils/betsQuery';
import { sportKeyLabel } from '../../utils/labels';
import { colors } from '../../theme/colors';
import { SPACE, RADIUS, TOUCH } from '../../theme/layout';
import { SIZE, numeric } from '../../theme/typography';
import { haptic } from '../../utils/haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { themedStyles } from '../../theme/themed';
import { useOddsFormat, oddsKeyboard } from '../../utils/useOdds';
import { oddsExample } from '../../utils/oddsField';

/**
 * Chips of values that actually exist in the data.
 *
 * Without them the tournament field is a guessing game: the stored name
 * carries a season ("StarLadder StarSeries Fall 26") and nothing on screen
 * ever showed it. They appear as you type, so a full list of 40 tournaments
 * never has to be rendered.
 */
function Suggestions({ pool, input, onPick }: {
  pool: string[]; input: string; onPick: (v: string) => void;
}) {
  const items = useMemo(() => suggest(pool, input, 6), [pool, input]);
  if (items.length === 0) return null;
  return (
    <View style={s.chips}>
      {items.map((v) => (
        <TouchableOpacity
          key={v}
          style={s.chip}
          onPress={() => { haptic.selection(); onPick(v); }}
          activeOpacity={0.75}
        >
          <Text style={s.chipText} numberOfLines={1}>{v}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export function BetsFilterScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const bets = useBetsStore((b) => b.bets);
  const { query, setQuery } = useBetsQuery();
  const { t } = useTranslation();
  const oddsFormat = useOddsFormat();

  // A local draft: nothing is applied until OK, so backing out of the screen
  // leaves the list exactly as it was found.
  const [draft, setDraft] = useState<BetsQuery>(query);
  const set = (k: keyof BetsQuery) => (v: string) => setDraft((d) => ({ ...d, [k]: v }));

  const vocab = useMemo(() => betsVocabulary(bets), [bets]);
  const sports = useMemo(() => betsSports(bets), [bets]);
  const pickSport = (key: string) => { haptic.selection(); setDraft((d) => ({ ...d, sport: key })); };
  const active = countBetsQuery(draft, oddsFormat);

  function apply() {
    haptic.selection();
    setQuery(draft);
    navigation.goBack();
  }

  return (
    <View style={s.container}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={s.body}
          showsVerticalScrollIndicator={false}
        >
          {/* The sports in the bets, as the team badge in the bet form names
              them — CS2, Dota 2, Хоккей (request from a phone). Chips, not a
              field: there are a handful, and each is one tap. */}
          {sports.length > 0 && (
            <Field style={s.field} label={t('filters.sport')} hint={t('filters.sportHint')}>
              <View style={s.chips}>
                {['', ...sports].map((key) => {
                  const on = draft.sport.toLowerCase() === key.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={key || 'any'}
                      style={[s.chip, on && s.chipOn]}
                      onPress={() => pickSport(key)}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                    >
                      <Text style={[s.chipText, on && s.chipTextOn]} numberOfLines={1}>
                        {key ? sportKeyLabel(t, key) : t('filters.anyM')}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </Field>
          )}

          <Field style={s.field} label={t('filters.tournament')} hint={t('filters.tournamentHint')}>
            <ClearableInput
              style={inputStyle}
              placeholder={t('filters.anyM')}
              placeholderTextColor={colors.textMuted}
              value={draft.tournament}
              onChangeText={set('tournament')}
              autoCorrect={false}
            />
            <Suggestions pool={vocab.tournaments} input={draft.tournament} onPick={set('tournament')} />
          </Field>

          <Field style={s.field} label={t('filters.team')} hint={t('filters.teamHint')}>
            <ClearableInput
              style={inputStyle}
              placeholder={t('filters.anyF')}
              placeholderTextColor={colors.textMuted}
              value={draft.team}
              onChangeText={set('team')}
              autoCorrect={false}
            />
            <Suggestions pool={vocab.teams} input={draft.team} onPick={set('team')} />
          </Field>

          <Field style={s.field} label={t('bet.odds')}>
            <View style={s.pair}>
              <TextInput
                style={[inputStyle, numeric, s.pairCell]}
                placeholder={`${t('filters.from')} ${oddsExample(oddsFormat, 1.5)}`}
                placeholderTextColor={colors.textMuted}
                value={draft.oddsFrom}
                onChangeText={set('oddsFrom')}
                keyboardType={oddsKeyboard(oddsFormat)}
              />
              <TextInput
                style={[inputStyle, numeric, s.pairCell]}
                placeholder={`${t('filters.to')} ${oddsExample(oddsFormat, 3)}`}
                placeholderTextColor={colors.textMuted}
                value={draft.oddsTo}
                onChangeText={set('oddsTo')}
                keyboardType={oddsKeyboard(oddsFormat)}
              />
            </View>
          </Field>

          <Field style={s.field} label={t('bet.date')} hint={t('filters.dateHint')}>
            {/* Calendars: typing YYYY-MM-DD by hand was the complaint. Each
                bound clears on its own — one date is a valid filter. */}
            <View style={s.pair}>
              <DateField
                style={s.pairCell}
                label={`${t('bet.date')} · ${t('filters.from')}`}
                value={draft.dateFrom}
                onChange={set('dateFrom')}
                placeholder={t('filters.from')}
                onClear={() => set('dateFrom')('')}
              />
              <DateField
                style={s.pairCell}
                label={`${t('bet.date')} · ${t('filters.to')}`}
                value={draft.dateTo}
                onChange={set('dateTo')}
                placeholder={t('filters.to')}
                onClear={() => set('dateTo')('')}
              />
            </View>
          </Field>

          <Text style={s.note}>
            {t('filters.note')}
          </Text>
        </ScrollView>

        <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, SPACE.md) }]}>
          <TouchableOpacity
            style={s.reset}
            onPress={() => { haptic.selection(); setDraft(EMPTY_BETS_QUERY); }}
            activeOpacity={0.75}
            disabled={active === 0}
          >
            <Text style={[s.resetText, active === 0 && s.resetTextOff]}>{t('filters.reset')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.ok} onPress={apply} activeOpacity={0.85}>
            <Text style={s.okText}>{t('common.ok')}{active > 0 ? ` · ${active}` : ''}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = themedStyles(() => ({
  container: { flex: 1, backgroundColor: colors.bg },
  body: { padding: SPACE.lg, paddingBottom: SPACE.xxl },
  // The filter's groups stand further apart than the bet form's rows.
  field: { marginBottom: SPACE.xl },
  pair: { flexDirection: 'row', gap: SPACE.sm },
  pairCell: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
  chip: {
    minHeight: TOUCH, justifyContent: 'center',
    maxWidth: '100%',
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.sm, backgroundColor: colors.bgElevated,
    borderWidth: 1, borderColor: colors.border,
  },
  chipText: { fontSize: SIZE.body, color: colors.textPrimary },
  chipOn: { borderColor: colors.purple, backgroundColor: colors.purpleDim },
  chipTextOn: { color: colors.purpleText, fontWeight: '600' },
  note: { fontSize: SIZE.micro, color: colors.textMuted, lineHeight: 15 },
  footer: {
    flexDirection: 'row', gap: SPACE.sm,
    paddingHorizontal: SPACE.lg, paddingTop: SPACE.md,
    borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg,
  },
  reset: {
    minHeight: TOUCH, justifyContent: 'center', alignItems: 'center',
    paddingHorizontal: SPACE.lg, borderRadius: RADIUS.sm,
    borderWidth: 1, borderColor: colors.border,
  },
  resetText: { fontSize: SIZE.body, fontWeight: '600', color: colors.textSecondary },
  resetTextOff: { color: colors.textMuted, opacity: 0.5 },
  ok: {
    flex: 1, minHeight: TOUCH, justifyContent: 'center', alignItems: 'center',
    borderRadius: RADIUS.sm, backgroundColor: colors.purple,
  },
  okText: { fontSize: SIZE.lead, fontWeight: '700', color: '#fff' },
}));
