import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { TouchableOpacity } from './Touchable';
import { Ionicons } from '@expo/vector-icons';
import { apiClient } from '../api/client';
import { showAlert } from '../components/AppAlert';
import { colors, themed } from '../theme/colors';
import { t } from '../i18n';

interface RideCompletionModalProps {
  visible: boolean;
  onClose: () => void;
  rideId: string;
  finalPrice: number | null;
  /** Taken off by the free ride promo; the passenger pays the rest. */
  discount?: number;
  promoNote?: string | null;
  driverName: string;
  onRatingSubmitted?: () => void;
}

export const RideCompletionModal: React.FC<RideCompletionModalProps> = ({
  visible,
  onClose,
  rideId,
  finalPrice,
  discount = 0,
  promoNote = null,
  driverName,
  onRatingSubmitted,
}) => {
  const [rating, setRating] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const handleRating = (stars: number) => {
    setRating(stars);
  };

  const submitRating = async () => {
    if (rating === 0) {
      return;
    }

    setSubmitting(true);
    try {
      await apiClient.post(`/rides/${rideId}/rate`, { stars: rating });
      onClose();
      onRatingSubmitted?.();
    } catch {
      showAlert(t("Не получилось"), t("Оценка не отправилась. Проверьте интернет и попробуйте ещё раз."));
    } finally {
      setSubmitting(false);
    }
  };

  const skipRating = () => {
    onClose();
    onRatingSubmitted?.();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={skipRating}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          
          {/* Иконка успеха */}
          <View style={styles.successIconBox}>
            <Ionicons name="checkmark" size={32} color={colors.success} style={styles.successIcon} />
          </View>

          {/* Заголовок и Цена */}
          <Text style={styles.modalTitle}>{t("Поездка завершена")}</Text>
          {finalPrice ? (
            <Text style={styles.priceText}>
              {Math.max(0, finalPrice - discount)} ₸
              {discount > 0 ? <Text style={styles.priceOld}>  {finalPrice} ₸</Text> : null}
            </Text>
          ) : null}
          {promoNote ? <Text style={styles.promoNote}>{promoNote}</Text> : null}
          
          {/* Инфо о водителе */}
          <View style={styles.driverBox}>
            <Text style={styles.driverLabel}>{t("Водитель")}</Text>
            <Text style={styles.driverText}>{driverName}</Text>
          </View>

          {/* Блок оценки */}
          <View style={styles.ratingSection}>
            <Text style={styles.ratingTitle}>{t("Оцените поездку")}</Text>
            
            <View style={styles.starsContainer}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity
                  key={star}
                  onPress={() => handleRating(star)}
                  style={styles.starButton}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={t("{0} из 5", [star])}
                  accessibilityState={{ selected: star <= rating }}
                >
                  <Text style={[
                    styles.starIcon, 
                    { color: star <= rating ? colors.warning : colors.border }
                  ]}>
                    ★
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Кнопки */}
          <View style={styles.buttonContainer}>
            <TouchableOpacity
              style={[styles.submitButton, rating === 0 && styles.disabledButton]}
              onPress={submitRating}
              disabled={rating === 0 || submitting}
            >
              {submitting ? (
                <ActivityIndicator color={colors.textInverse} />
              ) : (
                <Text style={styles.submitButtonText}>{t("Отправить оценку")}</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.skipButton}
              onPress={skipRating}
              disabled={submitting}
            >
              <Text style={styles.skipButtonText}>{t("Пропустить")}</Text>
            </TouchableOpacity>
          </View>

        </View>
      </View>
    </Modal>
  );
};

const styles = themed(() => StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: colors.surface,
    borderRadius: 32,
    padding: 32,
    alignItems: 'center',
    width: '100%',
    maxWidth: 400,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 20 },
    shadowOpacity: 0.5,
    shadowRadius: 30,
  },
  successIconBox: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.3)',
  },
  successIcon: {
    color: colors.success,
    fontSize: 32,
    fontWeight: '900',
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 8,
    textAlign: 'center',
  },
  priceOld: {
    color: colors.textTertiary,
    fontSize: 16,
    fontWeight: '700',
    textDecorationLine: 'line-through',
  },
  promoNote: {
    color: colors.successText,
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
    marginTop: -8,
    marginBottom: 16,
  },
  priceText: {
    fontSize: 36,
    fontWeight: '900',
    color: colors.success,
    marginBottom: 24,
  },
  driverBox: {
    backgroundColor: colors.bg,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 16,
    alignItems: 'center',
    marginBottom: 32,
    borderWidth: 1,
    borderColor: colors.border,
    width: '100%',
  },
  driverLabel: {
    fontSize: 12,
    color: colors.textTertiary,
    fontWeight: '700',
    marginBottom: 4,
  },
  driverText: {
    fontSize: 16,
    color: colors.text,
    fontWeight: '600',
  },
  ratingSection: {
    alignItems: 'center',
    marginBottom: 32,
    width: '100%',
  },
  ratingTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: 16,
  },
  starsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  starButton: {
    padding: 4,
  },
  starIcon: {
    fontSize: 44,
  },
  buttonContainer: {
    width: '100%',
    gap: 16,
  },
  submitButton: {
    backgroundColor: colors.surfaceInverse,
    borderRadius: 20,
    paddingVertical: 18,
    alignItems: 'center',
    width: '100%',
  },
  disabledButton: {
    backgroundColor: colors.surfaceRaised,
  },
  submitButtonText: {
    color: colors.textInverse,
    fontSize: 18,
    fontWeight: '800',
  },
  skipButton: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  skipButtonText: {
    color: colors.textTertiary,
    fontSize: 16,
    fontWeight: '600',
  },
}));