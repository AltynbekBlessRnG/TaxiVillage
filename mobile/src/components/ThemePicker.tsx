import React from 'react';
import { Text } from '../theme/Typography';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TouchableOpacity } from './Touchable';
import { colors, themed, type ThemePreference, themedList } from '../theme/colors';
import { setThemePreference, useThemePreference } from '../theme/themePreference';
import { t } from '../i18n';

const OPTIONS: Array<{ value: ThemePreference; label: string; icon: keyof typeof Ionicons.glyphMap }> = themedList(() => ([
  { value: 'system', label: t("Как в телефоне"), icon: 'phone-portrait-outline' },
  { value: 'light', label: t("Светлая"), icon: 'sunny-outline' },
  { value: 'dark', label: t("Тёмная"), icon: 'moon-outline' },
]));

/** Light, dark, or whatever the phone uses; applies at once. */
export const ThemePicker: React.FC = () => {
  const preference = useThemePreference();
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t("Тема")}</Text>
      <View style={styles.row} accessibilityRole="radiogroup">
        {OPTIONS.map((option) => {
          const selected = preference === option.value;
          return (
            <TouchableOpacity
              key={option.value}
              style={[styles.option, selected && styles.optionSelected]}
              onPress={() => {
                if (!selected) setThemePreference(option.value).catch(() => null);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={t("Тема: {0}", [option.label])}
            >
              <Ionicons name={option.icon} size={20} color={selected ? colors.onAccent : colors.textSecondary} />
              <Text style={[styles.label, selected && styles.labelSelected]} numberOfLines={2}>
                {option.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = themed(() =>
  StyleSheet.create({
    wrap: { marginTop: 8, marginBottom: 16 },
    title: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 10 },
    row: { flexDirection: 'row', gap: 8 },
    option: {
      flex: 1,
      minHeight: 64,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.sheetBorder,
      backgroundColor: colors.sheetCard,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingHorizontal: 4,
    },
    optionSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
    label: { color: colors.textMuted, fontSize: 13, fontWeight: '700', textAlign: 'center' },
    labelSelected: { color: colors.onAccent, fontWeight: '800' },
  }),
);
