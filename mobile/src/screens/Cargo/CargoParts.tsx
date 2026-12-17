import React from 'react';
import { Text } from '../../theme/Typography';
import { View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { RouteLine } from '../../components/Sheet/SheetParts';
import { colors } from '../../theme/colors';
import { CARGO_VEHICLE_LABELS, cargoWhen, loadersLabel, tenge, type CargoOrder } from '../../api/cargo';
import { cargoStyles as s } from './cargoStyles';
import { t } from '../../i18n';

/** Route, what to carry, and the terms, the same on every cargo screen. */
export const CargoSummary: React.FC<{ order: CargoOrder; priceLabel?: string; price?: string | null }> = ({
  order,
  priceLabel = t("Цена клиента"),
  price,
}) => (
  <>
    <RouteLine from={order.pickupAddress} to={order.dropoffAddress} compact />
    <Text style={s.description}>{order.description}</Text>
    <View style={s.facts}>
      <View style={s.fact}>
        <Ionicons name="time-outline" size={17} color={colors.sheetTextSecondary} />
        <Text style={s.factText}>{cargoWhen(order.scheduledAt)}</Text>
      </View>
      {order.vehicle !== 'ANY' ? (
        <View style={s.fact}>
          <MaterialCommunityIcons name="truck-outline" size={18} color={colors.sheetTextSecondary} />
          <Text style={s.factText}>{CARGO_VEHICLE_LABELS[order.vehicle]}</Text>
        </View>
      ) : null}
      {order.loaders > 0 ? (
        <View style={s.fact}>
          <MaterialCommunityIcons name="account-hard-hat-outline" size={18} color={colors.sheetTextSecondary} />
          <Text style={s.factText}>{loadersLabel(order.loaders)}</Text>
        </View>
      ) : null}
      <View style={{ marginLeft: 'auto', alignItems: 'flex-end' }}>
        <Text style={s.price}>{tenge(price ?? order.price)}</Text>
        <Text style={s.priceSmall}>{priceLabel}</Text>
      </View>
    </View>
  </>
);

export const driverCarText = (driver?: CargoOrder['driver']) =>
  [
    driver?.cargoVehicle ? CARGO_VEHICLE_LABELS[driver.cargoVehicle] : null,
    driver?.car ? `${driver.car.make} ${driver.car.model}`.trim() : null,
    driver?.car?.plateNumber,
  ]
    .filter(Boolean)
    .join(' · ');
