import React, { useCallback } from 'react';
import { Text } from '../theme/Typography';
import { StyleSheet, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../navigation/AppNavigator';
import { useMessagesSummary } from '../hooks/useMessagesSummary';
import { TouchableOpacity } from '../components/Touchable';
import { ServiceScreen } from '../components/ServiceScreen';
import { FadeInScreen } from '../components/FadeInScreen';
import { Avatar } from '../components/Sheet/SheetParts';
import { colors, themed, themedList } from '../theme/colors';
import { t } from '../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'Messages'>;
type MessagesSummary = ReturnType<typeof useMessagesSummary>;
type Thread =
  | (MessagesSummary['rideThreads'][number] & { kind: 'ride' })
  | (MessagesSummary['intercityThreads'][number] & { kind: 'intercity' });

const MONTHS = themedList(() => ([t("янв"), t("фев"), t("мар"), t("апр"), t("мая"), t("июн"), t("июл"), t("авг"), t("сен"), t("окт"), t("ноя"), t("дек")]));

/** "17:19" today, "вчера", or "12 ноя". */
const when = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const today = new Date();
  const days = Math.round(
    (new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() -
      new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) /
      86_400_000,
  );
  if (days === 0) {
    return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }
  if (days === 1) {
    return t("вчера");
  }
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
};

export const MessagesScreen: React.FC<Props> = ({ navigation }) => {
  const { rideThreads, intercityThreads, loading, refresh } = useMessagesSummary({ autoRefresh: false });

  useFocusEffect(
    useCallback(() => {
      refresh().catch(() => {});
    }, [refresh]),
  );

  // One list, newest first: who wrote matters more than which service.
  const threads: Thread[] = [
    ...rideThreads.map((item) => ({ ...item, kind: 'ride' as const })),
    ...intercityThreads.map((item) => ({ ...item, kind: 'intercity' as const })),
  ].sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());

  const open = (item: Thread) => {
    if (item.kind === 'ride') {
      navigation.navigate('ChatScreen', { rideId: item.rideId });
      return;
    }
    navigation.navigate('IntercityChat', {
      threadType: item.threadType,
      threadId: item.threadId,
      title: item.title,
    });
  };

  return (
    <FadeInScreen>
      <ServiceScreen asSheet loading={loading && threads.length === 0} accentColor={colors.accent} title={t("Сообщения")}>
        {threads.length === 0 ? (
          <View style={[styles.card, styles.empty]}>
            <Ionicons name="chatbubbles-outline" size={30} color={colors.sheetTextSecondary} />
            <Text style={styles.emptyText}>{t("Сообщений пока нет")}</Text>
          </View>
        ) : (
          <View style={styles.card}>
            {threads.map((item, index) => {
              const unread = item.unreadCount > 0;
              return (
                <TouchableOpacity
                  key={item.kind === 'ride' ? `ride:${item.rideId}` : `ic:${item.threadType}:${item.threadId}`}
                  style={[styles.row, index > 0 && styles.divider]}
                  onPress={() => open(item)}
                  accessibilityRole="button"
                  accessibilityLabel={t("{0}{1}", [item.title, unread ? `, новых: ${item.unreadCount}` : ''])}
                >
                  <View>
                    <Avatar name={item.title} size={48} />
                    <View style={styles.kind}>
                      {item.kind === 'ride' ? (
                        <Ionicons name="car" size={13} color={colors.sheetTextSecondary} />
                      ) : (
                        <MaterialCommunityIcons name="road-variant" size={13} color={colors.sheetTextSecondary} />
                      )}
                    </View>
                  </View>
                  <View style={styles.text}>
                    <View style={styles.line}>
                      <Text style={styles.name} numberOfLines={1}>{item.title}</Text>
                      <Text style={styles.time}>{when(item.lastMessageAt)}</Text>
                    </View>
                    <Text style={styles.sub} numberOfLines={1}>{item.subtitle}</Text>
                    <View style={styles.line}>
                      <Text style={[styles.last, unread && styles.lastUnread]} numberOfLines={1}>
                        {item.lastMessage}
                      </Text>
                      {unread ? (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>{item.unreadCount > 99 ? '99+' : item.unreadCount}</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ServiceScreen>
    </FadeInScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  kind: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '800' },
  time: { color: colors.sheetTextSecondary, fontSize: 13 },
  sub: { color: colors.sheetTextSecondary, fontSize: 13, marginTop: 1 },
  last: { flex: 1, color: colors.textMuted, fontSize: 15, marginTop: 2 },
  lastUnread: { color: colors.text, fontWeight: '700' },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: colors.dangerStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 28 },
  emptyText: { color: colors.sheetTextSecondary, fontSize: 15 },
}));
