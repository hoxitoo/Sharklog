import type { Ref } from 'react';
import { View, TouchableOpacity } from 'react-native';
import type { TextInput as RNTextInput, TextInputProps, StyleProp, ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { AppTextInput } from './AppText';
import { colors } from '../theme/colors';
import { themedStyles } from '../theme/themed';
import { TOUCH } from '../theme/layout';
import { GLYPH } from '../theme/typography';
import { haptic } from '../utils/haptics';

/**
 * A text field with a × that empties it — the bets search and the filter's
 * names had to be erased letter by letter (request from a phone). The × shows
 * only while there is text, and the field keeps its room for it all along, so
 * the text does not jump when it appears. Clearing keeps the keyboard: a
 * cleared search is usually typed again.
 *
 * `containerStyle` places the field (margins); `style` is the input itself.
 */
export function ClearableInput({ containerStyle, style, value, onChangeText, ref, ...rest }: TextInputProps & {
  containerStyle?: StyleProp<ViewStyle>;
  ref?: Ref<RNTextInput>;
}) {
  const { t } = useTranslation();
  const filled = (value ?? '').length > 0;
  return (
    <View style={containerStyle}>
      <AppTextInput
        {...rest}
        {...(ref ? { ref } : {})}
        {...(value !== undefined ? { value } : {})}
        {...(onChangeText ? { onChangeText } : {})}
        style={[style, s.input]}
      />
      {filled && (
        <TouchableOpacity
          style={s.clear}
          // The bets search is ~36 pt tall: slop up and down to a full 44.
          hitSlop={{ top: 4, bottom: 4 }}
          onPress={() => { haptic.selection(); onChangeText?.(''); }}
          activeOpacity={0.6}
          accessibilityRole="button"
          accessibilityLabel={t('common.clearField')}
        >
          <Ionicons name="close-circle" size={GLYPH.md} color={colors.textMuted} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const s = themedStyles(() => ({
  // Room for the ×, always: the text must not run under it.
  input: { paddingRight: TOUCH },
  // The full height of the field and a finger wide.
  clear: {
    position: 'absolute', top: 0, right: 0, bottom: 0, width: TOUCH,
    alignItems: 'center', justifyContent: 'center',
  },
}));
