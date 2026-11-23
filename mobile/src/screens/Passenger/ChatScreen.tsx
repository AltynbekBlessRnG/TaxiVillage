import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../../components/Sheet/SheetParts';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { createChatSocket, Message as ChatSocketMessage } from '../../api/chatSocket';
import { loadAuth } from '../../storage/authStorage';
import { showChatSafetyActions } from '../../utils/chatSafety';
import { showAlert } from '../../components/AppAlert';
import { useAndroidKeyboardInset } from '../../hooks/useAndroidKeyboardInset';
import { colors, themed } from '../../theme/colors';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'ChatScreen'>;

interface Message extends ChatSocketMessage {
  senderName?: string;
  receiverName?: string;
}

const mergeMessages = (current: Message[], incoming: Message[]) => {
  const merged = [...current];

  for (const message of incoming) {
    if (!merged.some((existing) => existing.id === message.id)) {
      merged.push(message);
    }
  }

  return merged.sort(
    (left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime(),
  );
};

export const ChatScreen: React.FC<Props> = ({ route, navigation }) => {
  const { rideId } = route.params;
  const insets = useSafeAreaInsets();
  const androidKeyboard = useAndroidKeyboardInset();
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());
  const flatListRef = useRef<FlatList>(null);
  const socketRef = useRef<any>(null);
  const currentUserId = useRef<string>('');
  const otherRoleRef = useRef<'DRIVER' | 'PASSENGER'>('DRIVER');

  const markRead = useCallback(async () => {
    try {
      await apiClient.post(`/chat/mark-read/${rideId}`);
    } catch {
      return;
    }
  }, [rideId]);

  const loadMessages = useCallback(
    async (cursor?: string | null) => {
      const response = await apiClient.get<{
        items: Message[];
        nextCursor: string | null;
        hasMore: boolean;
      }>(`/chat/messages/${rideId}`, {
        params: {
          cursor: cursor || undefined,
          limit: 30,
        },
      });

      setMessages((prev) =>
        cursor ? mergeMessages(response.data.items, prev) : mergeMessages([], response.data.items),
      );
      setNextCursor(response.data.nextCursor);
      setHasMore(response.data.hasMore);
    },
    [rideId],
  );

  const scrollToBottom = useCallback((animated = true) => {
    requestAnimationFrame(() => {
      flatListRef.current?.scrollToEnd({ animated });
    });
  }, []);

  useEffect(() => {
    const initChat = async () => {
      try {
        const auth = await loadAuth();
        if (!auth?.accessToken) return;

        currentUserId.current = auth.userId || '';
        otherRoleRef.current = auth.role === 'DRIVER' ? 'PASSENGER' : 'DRIVER';
        const blockedResponse = await apiClient
          .get<{ blockedUserIds: string[] }>('/moderation/blocked')
          .catch(() => null);
        setBlockedUserIds(new Set(blockedResponse?.data.blockedUserIds || []));
        const socket = createChatSocket();
        socketRef.current = socket;
        await socket.connect(rideId);

        socket.onMessage((message: Message) => {
          setMessages((prev) => mergeMessages(prev, [message]));
          scrollToBottom();
          void markRead();
        });

        socket.onError((error: any) => {
          showAlert(t("Ошибка"), error.message || t("Произошла ошибка"));
        });

        await loadMessages();
        scrollToBottom(false);
        await markRead();
      } catch {
        showAlert(t("Ошибка"), t("Не удалось загрузить чат"));
      }
    };

    initChat();
    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [loadMessages, markRead, rideId, scrollToBottom]);

  const loadOlderMessages = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMore) {
      return;
    }

    setLoadingMore(true);
    try {
      await loadMessages(nextCursor);
    } catch {
      showAlert(t("Ошибка"), t("Не удалось загрузить предыдущие сообщения"));
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, loadMessages, loadingMore, nextCursor]);

  const sendMessage = async () => {
    if (!newMessage.trim() || loading) return;

    setLoading(true);
    try {
      const auth = await loadAuth();
      if (!auth?.accessToken) return;

      const receiverType = auth.role === 'DRIVER' ? 'PASSENGER' : 'DRIVER';
      const response = await apiClient.post<Message>(`/chat/send/${rideId}`, {
        content: newMessage.trim(),
        receiverType,
      });
      if (response.data) {
        setMessages((prev) => mergeMessages(prev, [response.data]));
      }
      setNewMessage('');
      scrollToBottom();
      await markRead();
    } catch {
      showAlert(t("Ошибка"), t("Не удалось отправить сообщение"));
    } finally {
      setLoading(false);
    }
  };

  // The other person's name heads the chat; it comes with the messages.
  const otherName = messages.reduce<string | null>((found, message) => {
    if (found) return found;
    const mine = message.senderId === currentUserId.current;
    return (mine ? message.receiverName : message.senderName) || null;
  }, null);
  const fallbackName = otherRoleRef.current === 'DRIVER' ? t("Водитель") : t("Пассажир");

  const renderMessage = ({ item }: { item: Message }) => {
    const isOwnMessage = item.senderId === currentUserId.current;
    if (!isOwnMessage && blockedUserIds.has(item.senderId)) {
      return null;
    }
    // Left is them, right is you - the side already says who wrote it, so the
    // bubble carries only the text and the time.
    return (
      <View style={[styles.messageContainer, isOwnMessage && styles.ownMessage]}>
        <TouchableOpacity
          activeOpacity={isOwnMessage ? 1 : 0.8}
          onLongPress={
            isOwnMessage
              ? undefined
              : () =>
                  showChatSafetyActions({
                    messageId: item.id,
                    targetUserId: item.senderId,
                    onBlocked: (userId) =>
                      setBlockedUserIds((current) => new Set([...current, userId])),
                  })
          }
          accessibilityHint={isOwnMessage ? undefined : t("Удерживайте, чтобы пожаловаться или заблокировать")}
          style={[styles.messageContent, isOwnMessage && styles.ownBubble]}
        >
          <Text style={[styles.messageText, isOwnMessage && styles.ownMessageText]}>{item.content}</Text>
          <Text style={[styles.timestamp, isOwnMessage && styles.ownTimestamp]}>
            {new Date(item.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
          </Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SafeAreaView edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel={t("Назад")}
        >
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </TouchableOpacity>
        <Avatar name={otherName} size={40} />
        <Text style={styles.headerTitle} numberOfLines={1}>{otherName || fallbackName}</Text>
      </View>
      </SafeAreaView>

      <FlatList
        ref={flatListRef}
        data={messages}
        renderItem={renderMessage}
        keyExtractor={(item) => item.id}
        style={styles.messagesList}
        contentContainerStyle={styles.messagesContainer}
        onContentSizeChange={() => scrollToBottom(false)}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>{t("Сообщений пока нет")}</Text>
            <Text style={styles.emptyText}>
              {t("Напишите, если не видите друг друга: «я у ворот», «белая машина у магазина».")}</Text>
          </View>
        }
        ListHeaderComponent={
          hasMore ? (
            <TouchableOpacity
              style={[styles.loadMoreButton, loadingMore && styles.loadMoreButtonDisabled]}
              onPress={loadOlderMessages}
              disabled={loadingMore}
            >
              <Text style={styles.loadMoreButtonText}>
                {loadingMore ? t("Загружаем...") : t("Показать предыдущие")}
              </Text>
            </TouchableOpacity>
          ) : null
        }
      />

      {/* Keep the field above Android's gesture bar and the iPhone home line. */}
      <View style={[styles.inputContainer, { paddingBottom: 12 + insets.bottom + androidKeyboard }]}>
        {blockedUserIds.size > 0 ? (
          <Text style={styles.blockedNotice}>{t("Заблокированные сообщения скрыты")}</Text>
        ) : null}
        <TextInput
          style={styles.textInput}
          value={newMessage}
          onChangeText={setNewMessage}
          placeholder={t("Сообщение")}
          placeholderTextColor={colors.textTertiary}
          multiline
          maxLength={500}
          editable={!loading}
        />
        <TouchableOpacity style={[styles.sendButton, !newMessage.trim() && styles.sendButtonDisabled]} onPress={sendMessage} disabled={!newMessage.trim() || loading} accessibilityRole="button" accessibilityLabel={t("Отправить")}>
          {loading ? (
            <ActivityIndicator size="small" color={colors.onAccent} />
          ) : (
            <Ionicons name="send" size={20} color={colors.onAccent} />
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = themed(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, backgroundColor: colors.sheet, borderBottomWidth: 1, borderBottomColor: colors.sheetBorder },
  backButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.sheetCard, borderWidth: 1, borderColor: colors.sheetBorder },
  headerTitle: { flex: 1, fontSize: 17, fontWeight: '800', color: colors.text },
  messagesList: { flex: 1 },
  messagesContainer: { flexGrow: 1, paddingHorizontal: 20, paddingBottom: 20 },
  emptyState: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '800', marginBottom: 8 },
  emptyText: { color: colors.textSecondary, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  loadMoreButton: {
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
    marginTop: 4,
  },
  loadMoreButtonDisabled: {
    opacity: 0.6,
  },
  loadMoreButtonText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  messageContainer: { marginVertical: 4, maxWidth: '84%', alignSelf: 'flex-start' },
  ownMessage: { alignSelf: 'flex-end' },
  timestamp: { fontSize: 12, color: colors.textTertiary, marginTop: 4, alignSelf: 'flex-end' },
  ownTimestamp: { color: colors.onAccent, opacity: 0.7 },
  messageContent: { backgroundColor: colors.sheetCard, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, borderBottomLeftRadius: 6, borderWidth: 1, borderColor: colors.sheetBorder, maxWidth: '100%' },
  ownBubble: { backgroundColor: colors.accent, borderColor: colors.accent, borderBottomLeftRadius: 20, borderBottomRightRadius: 6 },
  messageText: { fontSize: 16, color: colors.text, lineHeight: 22 },
  ownMessageText: { color: colors.onAccent },
  inputContainer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 16, paddingTop: 10, backgroundColor: colors.sheet, borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  blockedNotice: { position: 'absolute', top: -22, left: 20, color: colors.textSecondary, fontSize: 12 },
  textInput: { flex: 1, minHeight: 50, maxHeight: 110, backgroundColor: colors.sheetCard, color: colors.text, borderRadius: 25, borderWidth: 1, borderColor: colors.sheetBorder, paddingHorizontal: 18, paddingTop: 13, paddingBottom: 13, fontSize: 16 },
  sendButton: { width: 50, height: 50, borderRadius: 25, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  sendButtonDisabled: { opacity: 0.55 },
}));
