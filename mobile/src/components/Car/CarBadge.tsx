import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { carPaint, isDarkPaint } from '../../utils/carColor';
import { colors, themed } from '../../theme/colors';

/**
 * The car icon in the colour of the actual car, so "белая Camry" is
 * something a passenger can match against the street at a glance.
 */
export const CarBadge: React.FC<{ colorName?: string | null; size?: number }> = ({
  colorName,
  size = 44,
}) => {
  const paint = carPaint(colorName);
  return (
    <View
      style={[
        styles.plate,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: isDarkPaint(paint) ? colors.textTertiary : colors.surfaceRaised,
        },
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Ionicons name="car-sport" size={Math.round(size * 0.58)} color={paint} />
    </View>
  );
};

const styles = themed(() => StyleSheet.create({
  plate: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
}));
