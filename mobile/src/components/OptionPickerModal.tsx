import React from 'react';
import { Text } from '../theme/Typography';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { TouchableOpacity } from './Touchable';
import { colors, themed } from '../theme/colors';

type Option = {
  label: string;
  value: string;
};

type Props = {
  visible: boolean;
  title: string;
  options: Option[];
  selectedValue?: string;
  onSelect: (value: string) => void;
  onClose: () => void;
};

export const OptionPickerModal: React.FC<Props> = ({
  visible,
  title,
  options,
  selectedValue,
  onSelect,
  onClose,
}) => (
  <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <Pressable style={styles.backdrop} onPress={onClose}>
      <Pressable style={styles.card} onPress={() => null}>
        <Text style={styles.title}>{title}</Text>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.list}>
          {options.map((option) => {
            const active = option.value === selectedValue;
            return (
              <TouchableOpacity
                key={`${title}-${option.value}`}
                style={[styles.option, active && styles.optionActive]}
                activeOpacity={0.9}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  onSelect(option.value);
                  onClose();
                }}
              >
                <Text style={[styles.optionText, active && styles.optionTextActive]}>{option.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </Pressable>
    </Pressable>
  </Modal>
);

const styles = themed(() => StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(9, 9, 11, 0.72)',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    maxHeight: '78%',
    backgroundColor: colors.sheet,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.sheetEdge,
    padding: 18,
  },
  title: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900',
    marginBottom: 14,
  },
  list: {
    gap: 10,
  },
  option: {
    backgroundColor: colors.sheetCard,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    paddingHorizontal: 16,
    minHeight: 52,
    justifyContent: 'center',
  },
  // Filled like the choice chips on the screens, so the current pick reads at a glance.
  optionActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  optionText: {
    color: colors.textMuted,
    fontSize: 15,
    fontWeight: '700',
  },
  optionTextActive: {
    color: colors.onAccent,
    fontWeight: '800',
  },
}));
