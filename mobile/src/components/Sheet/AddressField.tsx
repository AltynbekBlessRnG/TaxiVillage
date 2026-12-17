import React, { useState } from 'react';
import { Text, TextInput } from '../../theme/Typography';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { TouchableOpacity } from '../Touchable';
import { resolveAddressForPoint } from '../../api/places';
import { usePassengerFlowStore } from '../../screens/Passenger/home/usePassengerFlowStore';
import { colors, themed } from '../../theme/colors';
import { t } from '../../i18n';

export type AddressValue = {
  address: string;
  coords: { lat: number; lng: number } | null;
};

/**
 * Where the passenger is on the map right now, if the app already knows it
 * well enough to offer it as an address without any typing.
 */
export const knownPassengerAddress = (): AddressValue => {
  const flow = usePassengerFlowStore.getState();
  const known =
    flow.fromCoord &&
    flow.fromLocationPrecision === 'EXACT' &&
    !/Определяем|Откуда вас|Точка на карте/.test(flow.fromAddress);
  return known ? { address: flow.fromAddress, coords: flow.fromCoord } : { address: '', coords: null };
};

/** One card: a pin, the address as an input, and a button for "where I am". */
export const AddressField: React.FC<{
  label: string;
  value: AddressValue;
  onChange: (next: AddressValue) => void;
  placeholder?: string;
  /** Pin colour; the filled locate button takes it too. */
  color?: string;
  onColor?: string;
  onLocateDenied?: () => void;
}> = ({
  label,
  value,
  onChange,
  placeholder = t("Улица, дом, ориентир"),
  color = colors.info,
  onColor = colors.white,
  onLocateDenied,
}) => {
  const [locating, setLocating] = useState(false);

  const locate = async () => {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      onLocateDenied?.();
      return;
    }
    setLocating(true);
    try {
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const coords = { lat: position.coords.latitude, lng: position.coords.longitude };
      const named = await resolveAddressForPoint(coords.lat, coords.lng).catch(() => '');
      onChange({
        address: named && named !== 'Точка на карте' ? named : value.address,
        coords,
      });
    } finally {
      setLocating(false);
    }
  };

  return (
    <View style={styles.card}>
      <Ionicons name="location-outline" size={22} color={color} />
      <View style={styles.flex}>
        <Text style={styles.label}>{label}</Text>
        <TextInput
          value={value.address}
          onChangeText={(address) => onChange({ address, coords: null })}
          style={[styles.input, !value.address && styles.inputEmpty]}
          placeholder={placeholder}
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel={label}
        />
      </View>
      <TouchableOpacity
        style={[styles.locate, value.coords && { backgroundColor: color }]}
        onPress={() => {
          locate().catch(() => setLocating(false));
        }}
        disabled={locating}
        accessibilityRole="button"
        accessibilityLabel={value.coords ? t("Геопозиция выбрана") : t("Использовать мою геопозицию")}
      >
        {locating ? (
          <ActivityIndicator size="small" color={colors.text} />
        ) : (
          <Ionicons
            name={value.coords ? 'navigate' : 'locate-outline'}
            size={20}
            color={value.coords ? onColor : colors.text}
          />
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 10,
    marginBottom: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  label: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '600' },
  input: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    paddingVertical: 2,
    paddingHorizontal: 0,
  },
  // The hint in plain weight, so an empty field never reads as filled in.
  inputEmpty: { fontWeight: '400' },
  locate: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
