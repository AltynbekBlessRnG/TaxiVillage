import React from 'react';
import { Text } from '../theme/Typography';
import { StyleSheet, View } from 'react-native';
import { TouchableOpacity } from './Touchable';
import { colors, themed, themedList } from '../theme/colors';
import { setLanguage, t, useLanguage, type Language } from '../i18n';

// Each language names itself, so whoever cannot read the current one still
// finds their own.
const OPTIONS: Array<{ value: Language; label: string }> = themedList(() => ([
  { value: 'ru', label: t("Русский") },
  { value: 'kk', label: t("Қазақша") },
]));

/** Full row for a profile; `compact` is the small switch on the login screen. */
export const LanguagePicker: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const language = useLanguage();
  const row = (
    <View style={[styles.row, compact && styles.rowCompact]} accessibilityRole="radiogroup">
      {OPTIONS.map((option) => {
        const selected = language === option.value;
        return (
          <TouchableOpacity
            key={option.value}
            style={[styles.option, compact && styles.optionCompact, selected && styles.optionSelected]}
            onPress={() => {
              if (!selected) setLanguage(option.value).catch(() => null);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
          >
            <Text style={[styles.label, selected && styles.labelSelected]}>
              {compact ? (option.value === 'kk' ? t("ҚАЗ") : t("РУС")) : option.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
  if (compact) return row;
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('Язык')}</Text>
      {row}
    </View>
  );
};

const styles = themed(() =>
  StyleSheet.create({
    wrap: { marginTop: 8, marginBottom: 8 },
    title: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 10 },
    row: { flexDirection: 'row', gap: 8 },
    rowCompact: { gap: 4, padding: 4, borderRadius: 14, backgroundColor: colors.surfaceRaised },
    option: {
      flex: 1,
      minHeight: 52,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.sheetBorder,
      backgroundColor: colors.sheetCard,
      alignItems: 'center',
      justifyContent: 'center',
    },
    optionCompact: { flex: 0, minHeight: 36, minWidth: 52, borderRadius: 10, borderWidth: 0, backgroundColor: 'transparent' },
    optionSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
    label: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
    labelSelected: { color: colors.onAccent, fontWeight: '800' },
  }),
);
