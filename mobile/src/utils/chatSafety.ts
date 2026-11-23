import { apiClient } from '../api/client';
import { showAlert } from '../components/AppAlert';
import { t } from '../i18n';

type ChatSafetyParams = {
  messageId: string;
  targetUserId: string;
  onBlocked: (userId: string) => void;
};

async function reportMessage(messageId: string) {
  await apiClient.post('/moderation/report', {
    messageId,
    reason: t("Нежелательное или оскорбительное сообщение"),
    context: 'Жалоба отправлена пользователем из меню сообщения в мобильном приложении.',
  });
  showAlert(t("Жалоба отправлена"), t("Мы сохранили сообщение и проверим обращение."));
}

async function blockUser(targetUserId: string, onBlocked: (userId: string) => void) {
  await apiClient.post('/moderation/block', { blockedUserId: targetUserId });
  onBlocked(targetUserId);
  showAlert(
    t("Пользователь заблокирован"),
    t("Его сообщения скрыты. При необходимости напишите в поддержку из профиля."),
  );
}

export function showChatSafetyActions({ messageId, targetUserId, onBlocked }: ChatSafetyParams) {
  showAlert(t("Безопасность чата"), t("Выберите действие для этого сообщения."), [
    { text: t("Отмена"), style: 'cancel' },
    {
      text: t("Пожаловаться"),
      onPress: () => {
        void reportMessage(messageId).catch(() => {
          showAlert(t("Ошибка"), t("Не удалось отправить жалобу. Попробуйте ещё раз."));
        });
      },
    },
    {
      text: t("Заблокировать"),
      style: 'destructive',
      onPress: () => {
        showAlert(t("Заблокировать пользователя?"), t("Его сообщения будут скрыты в приложении."), [
          { text: t("Отмена"), style: 'cancel' },
          {
            text: t("Заблокировать"),
            style: 'destructive',
            onPress: () => {
              void blockUser(targetUserId, onBlocked).catch(() => {
                showAlert(t("Ошибка"), t("Не удалось заблокировать пользователя."));
              });
            },
          },
        ]);
      },
    },
  ]);
}
