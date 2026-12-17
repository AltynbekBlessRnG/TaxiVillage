import React, { useState } from 'react';
import { Text } from '../theme/Typography';
import { Linking, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TouchableOpacity } from './Touchable';
import { colors, themed, themedList } from '../theme/colors';
import { t } from '../i18n';

const legalBaseUrl = (
  process.env.EXPO_PUBLIC_LEGAL_BASE_URL || 'https://taxi.vensence.com'
).replace(/\/+$/, '');

const links = themedList(() => ([
  { label: t("Политика конфиденциальности"), url: `${legalBaseUrl}/privacy-policy.html` },
  { label: t("Условия использования"), url: `${legalBaseUrl}/terms.html` },
  { label: t("Удаление аккаунта"), url: `${legalBaseUrl}/delete-account.html` },
  { label: t("Поддержка"), url: `${legalBaseUrl}/support.html` },
]));

/** One row, «Помощь и документы», that opens into the four links. */
export const LegalLinks: React.FC = () => {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.card}>
      <TouchableOpacity
        style={styles.head}
        onPress={() => setOpen((value) => !value)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Ionicons name="document-text-outline" size={22} color={colors.sheetTextSecondary} />
        <View style={styles.flex}>
          <Text style={styles.title}>{t("Помощь и документы")}</Text>
          <Text style={styles.sub}>{t("Политика, условия, поддержка")}</Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={colors.sheetTextSecondary} />
      </TouchableOpacity>
      {open
        ? links.map((item) => (
            <TouchableOpacity
              key={item.label}
              style={styles.link}
              accessibilityRole="link"
              onPress={() => Linking.openURL(item.url).catch(() => null)}
            >
              <Text style={styles.linkText}>{item.label}</Text>
              <Ionicons name="open-outline" size={16} color={colors.sheetTextSecondary} />
            </TouchableOpacity>
          ))
        : null}
    </View>
  );
};

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64 },
  title: { color: colors.text, fontSize: 16, fontWeight: '700' },
  sub: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 2 },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 50,
    borderTopWidth: 1,
    borderTopColor: colors.sheetBorder,
  },
  linkText: { color: colors.text, fontSize: 15, fontWeight: '600' },
}));
