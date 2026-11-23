import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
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
import { apiClient } from '../../api/client';
import {
  createIntercityChatSocket,
  IntercityMessage,
} from '../../api/intercityChatSocket';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { loadAuth } from '../../storage/authStorage';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { resolveApiAssetUrl } from '../../utils/assets';
import { showChatSafetyActions } from '../../utils/chatSafety';
import { useAndroidKeyboardInset } from '../../hooks/useAndroidKeyboardInset';
import { colors, themed } from '../../theme/colors';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'IntercityChat'>;

const mergeMessages = (current: IntercityMessage[], incoming: IntercityMessage[]) => {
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

export const IntercityChatScreen: React.FC<Props> = ({ navigation, route }) => {
  const { threadType, threadId, title } = route.params;
  const insets = useSafeAreaInsets();
  const androidKeyboard = useAndroidKeyboardInset();
  const [messages, setMessages] = useState<IntercityMessage[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<{ visible: boolean; title: string; message: string }>({
    visible: false,
    title: '',
    message: '',
  });
  const flatListRef = useRef<FlatList>(null);
  const socketRef = useRef<any>(null);
  const currentUserId = useRef<string>('');

  const markRead = useCallback(async () => {
    try {
      await apiClient.post('/intercity-chat/mark-read', { threadType, threadId });
    } catch {
      return;
    }
  }, [threadId, threadType]);

  const loadMessages = useCallback(
    async (cursor?: string | null) => {
      const response = await apiClient.get<{
        items: IntercityMessage[];
        nextCursor: string | null;
        hasMore: boolean;
      }>('/intercity-chat/messages', {
        params: {
          threadType,
          threadId,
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
    [threadId, threadType],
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
        if (!auth?.accessToken) {
          return;
        }

        currentUserId.current = auth.userId || '';
        const blockedResponse = await apiClient
          .get<{ blockedUserIds: string[] }>('/moderation/blocked')
          .catch(() => null);
        setBlockedUserIds(new Set(blockedResponse?.data.blockedUserIds || []));
        const socket = createIntercityChatSocket();
        socketRef.current = socket;
        await socket.connect(threadType, threadId);

        socket.onMessage((message: IntercityMessage) => {
          setMessages((prev) => mergeMessages(prev, [message]));
          scrollToBottom();
          void markRead();
        });

        socket.onError((error: any) => {
          setModal({
            visible: true,
            title: t("Ошибка"),
            message: error.message || t("Произошла ошибка"),
          });
        });

        await loadMessages();
        scrollToBottom(false);
        await markRead();
      } catch {
        setModal({
          visible: true,
          title: t("Ошибка"),
          message: t("Не удалось загрузить чат межгорода"),
        });
      }
    };

    initChat();
    return () => {
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [loadMessages, markRead, scrollToBottom, threadId, threadType]);

  const loadOlderMessages = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMore) {
      return;
    }

    setLoadingMore(true);
    try {
      await loadMessages(nextCursor);
    } catch {
      setModal({
        visible: true,
        title: t("Ошибка"),
        message: t("Не удалось загрузить предыдущие сообщения"),
      });
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, loadMessages, loadingMore, nextCursor]);

  const sendMessage = async () => {
    if (!newMessage.trim() || loading) {
      return;
    }

    setLoading(true);
    try {
      const response = await apiClient.post<IntercityMessage>('/intercity-chat/send', {
        threadType,
        threadId,
        content: newMessage.trim(),
      });
      if (response.data) {
        setMessages((prev) => mergeMessages(prev, [response.data]));
      }
      setNewMessage('');
      scrollToBottom();
      await markRead();
    } catch {
      setModal({
        visible: true,
        title: t("Ошибка"),
        message: t("Не удалось отправить сообщение"),
      });
    } finally {
      setLoading(false);
    }
  };

  const renderMessage = ({ item }: { item: IntercityMessage }) => {
    const isOwnMessage = item.senderId === currentUserId.current;
    if (!isOwnMessage && blockedUserIds.has(item.senderId)) {
      return null;
    }
    const senderName = item.senderName || t("Участник");
    const avatarUri = resolveApiAssetUrl(item.senderAvatarUrl);
    const initials =
      senderName
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join('') || '?';

    return (
      <View style={[styles.messageContainer, isOwnMessage && styles.ownMessage]}>
        {/* Your own side needs no label; theirs carries just the name, since a
            trip thread can hold several passengers. */}
        {isOwnMessage ? null : (
        <View style={styles.messageHeader}>
          <View style={styles.messageAuthorRow}>
            <View style={styles.avatarWrap}>
              {avatarUri ? (
                <Image source={{ uri: avatarUri }} style={styles.avatarImage} />
              ) : (
                <Text style={styles.avatarText}>{initials}</Text>
              )}
            </View>
            <View style={styles.messageMeta}>
              <Text style={styles.senderName}>{senderName}</Text>
            </View>
          </View>
        </View>
        )}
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
          <Text style={styles.messageText}>{item.content}</Text>
          <Text style={styles.bubbleTime}>
            {new Date(item.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
          </Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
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
        <Avatar name={null} size={40} />
        <Text style={styles.headerTitle} numberOfLines={1}>{title || t("Чат межгорода")}</Text>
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

      <View style={[styles.inputContainer, { paddingBottom: 12 + insets.bottom + androidKeyboard }]}>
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
        <TouchableOpacity
          style={[styles.sendButton, !newMessage.trim() && styles.sendButtonDisabled]}
          onPress={sendMessage}
          disabled={!newMessage.trim() || loading}
          accessibilityRole="button"
          accessibilityLabel={t("Отправить")}
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.onAccent} />
          ) : (
            <Ionicons name="send" size={20} color={colors.onAccent} />
          )}
        </TouchableOpacity>
      </View>

      <DarkAlertModal
        visible={modal.visible}
        title={modal.title}
        message={modal.message}
        primaryLabel={t("Понятно")}
        onPrimary={() => setModal({ visible: false, title: '', message: '' })}
      />
    </KeyboardAvoidingView>
  );
};

const styles = themed(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, backgroundColor: colors.sheet, borderBottomWidth: 1, borderBottomColor: colors.sheetBorder },
  backButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.sheetCard, borderWidth: 1, borderColor: colors.sheetBorder },
  headerTitle: { flex: 1, fontSize: 17, fontWeight: '800', color: colors.text },
  messagesList: { flex: 1 },
  messagesContainer: { paddingHorizontal: 20, paddingBottom: 20 },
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
  loadMoreButtonDisabled: { opacity: 0.6 },
  loadMoreButtonText: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  messageContainer: { marginVertical: 8, maxWidth: '84%', alignSelf: 'flex-start' },
  ownMessage: { alignSelf: 'flex-end' },
  messageHeader: {
    marginBottom: 8,
  },
  messageAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatarWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '800',
  },
  messageMeta: {
    flex: 1,
  },
  senderName: { fontSize: 12, color: colors.textSecondary, fontWeight: '700' },
  messageContent: { backgroundColor: colors.sheetCard, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, borderBottomLeftRadius: 6, borderWidth: 1, borderColor: colors.sheetBorder, maxWidth: '100%' },
  ownBubble: { backgroundColor: colors.accent, borderColor: colors.accent, borderBottomLeftRadius: 20, borderBottomRightRadius: 6 },
  messageText: { fontSize: 16, color: colors.text, lineHeight: 22 },
  bubbleTime: { fontSize: 12, color: colors.textTertiary, marginTop: 4, alignSelf: 'flex-end' },
  inputContainer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 16, paddingTop: 10, backgroundColor: colors.sheet, borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  textInput: { flex: 1, minHeight: 50, maxHeight: 110, backgroundColor: colors.sheetCard, color: colors.text, borderRadius: 25, borderWidth: 1, borderColor: colors.sheetBorder, paddingHorizontal: 18, paddingTop: 13, paddingBottom: 13, fontSize: 16 },
  sendButton: { width: 50, height: 50, borderRadius: 25, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  sendButtonDisabled: { opacity: 0.55 },
}));
