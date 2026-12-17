import React, { useMemo, useState } from 'react';
import { Text } from '../../../theme/Typography';
import {
  Modal,
  StyleSheet,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../../components/Touchable';
import { SearchSheet } from '../../../components/Passenger/SearchSheet';
import { ConfirmationSheet } from '../../../components/Passenger/ConfirmationSheet';
import { SearchingSheet } from '../../../components/Passenger/SearchingSheet';
import { SearchingDetailsSheet } from '../../../components/Passenger/SearchingDetailsSheet';
import { ActiveOrderSheet } from '../../../components/Passenger/ActiveOrderSheet';
import type { PassengerCoordinates, PassengerScreenState, PassengerStop } from './usePassengerFlowStore';
import type { RideQuote } from './useRideQuote';
import { showAlert } from '../../../components/AppAlert';
import { colors, themed } from '../../../theme/colors';
import { t } from '../../../i18n';

interface Props {
  screenState: PassengerScreenState;
  activeService: 'Такси' | 'Курьер' | 'Еда' | 'Межгород' | 'Грузовое';
  loading: boolean;
  rideQuote: RideQuote | null;
  onRaiseRidePrice: (nextPrice: number) => Promise<void>;
  fromAddress: string;
  toAddress: string;
  fromCoord: PassengerCoordinates | null;
  toCoord: PassengerCoordinates | null;
  fromLocationPrecision: 'EXACT' | 'LANDMARK_TEXT';
  toLocationPrecision: 'EXACT' | 'LANDMARK_TEXT';
  offeredPrice: string;
  comment: string;
  stops: PassengerStop[];
  isStopSelectionMode: boolean;
  showSearchingDetails: boolean;
  mapPickTarget: 'from' | 'to' | 'stop';
  searchMode: 'route' | 'stop';
  searchInitialField: 'from' | 'to';
  courierItemDescription: string;
  courierPackageWeight: string;
  courierPackageSize: string;
  userLocation?: PassengerCoordinates | null;
  activeRide: any;
  activeCourierOrder: any;
  etaSeconds?: number | null;
  rideUnreadCount: number;
  mapCenter?: PassengerCoordinates | null;
  onCloseSearch: () => void;
  onMapPickStart: (field: 'from' | 'to' | 'stop') => void;
  onSearchSubmit: () => void;
  onAddressSelect: (field: 'from' | 'to', address: string, lat: number, lng: number) => void;
  onCustomLandmarkSelect: (field: 'from' | 'to', address: string) => void;
  onDestinationReady: () => void;
  onMapPickConfirm: () => Promise<void>;
  onOrder: () => void;
  onEditAddress: () => void;
  onOrderSetupClose: () => void;
  setPrice: (value: string) => void;
  setComment: (value: string) => void;
  onRequestAddStop: () => void;
  onRemoveStop: (index: number) => void;
  setItemDescription: (value: string) => void;
  setPackageWeight: (value: string) => void;
  setPackageSize: (value: string) => void;
  onCancelSearching: () => void;
  onShowSearchingDetails: () => void;
  onHideSearchingDetails: () => void;
  onOpenRideChat?: () => void;
}

const hasValidCoordinates = (coords?: PassengerCoordinates | null) =>
  !!coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng) && !(coords.lat === 0 && coords.lng === 0);

export const PassengerSheetHost: React.FC<Props> = ({
  screenState,
  activeService,
  loading,
  rideQuote,
  onRaiseRidePrice,
  fromAddress,
  toAddress,
  fromCoord: _fromCoord,
  toCoord,
  fromLocationPrecision,
  toLocationPrecision,
  offeredPrice,
  comment,
  stops,
  isStopSelectionMode,
  showSearchingDetails,
  mapPickTarget: _mapPickTarget,
  searchMode,
  searchInitialField,
  courierItemDescription,
  courierPackageWeight,
  courierPackageSize,
  userLocation,
  activeRide,
  activeCourierOrder,
  etaSeconds,
  rideUnreadCount,
  onCloseSearch,
  onMapPickStart,
  onSearchSubmit,
  onAddressSelect,
  onCustomLandmarkSelect,
  onDestinationReady,
  onMapPickConfirm,
  onOrder,
  onEditAddress,
  onOrderSetupClose,
  setPrice,
  setComment,
  onRequestAddStop,
  onRemoveStop,
  setItemDescription,
  setPackageWeight,
  setPackageSize,
  onCancelSearching,
  onShowSearchingDetails,
  onHideSearchingDetails,
  onOpenRideChat,
}) => {
  const [cancelConfirmVisible, setCancelConfirmVisible] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isSearchingRide =
    activeRide?.status === 'SEARCHING_DRIVER' || activeCourierOrder?.status === 'SEARCHING_COURIER';
  const cancelTitle = useMemo(
    () => (activeService === 'Курьер' ? t("Отменить доставку?") : t("Отменить поездку?")),
    [activeService],
  );
  const cancelDescription = useMemo(
    () =>
      activeService === 'Курьер'
        ? t("Мы прекратим поиск курьера для этого заказа.")
        : t("Мы прекратим поиск водителя для этого заказа."),
    [activeService],
  );

  const handleOrderPress = async () => {
    try {
      await onOrder();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Не удалось выполнить действие');
    }
  };

  const handleConfirmCancel = async () => {
    setCancelConfirmVisible(false);
    try {
      await onCancelSearching();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Не удалось отменить заказ');
    }
  };

  return (
    <>
      <SearchSheet
        visible={screenState === 'SEARCH'}
        initialField={searchInitialField}
        mode={searchMode}
        fromAddress={fromAddress}
        setFromAddress={() => {}}
        toAddress={toAddress}
        setToAddress={() => {}}
        isStopSelectionMode={isStopSelectionMode}
        userLocation={userLocation}
        onClose={onCloseSearch}
        onMapPick={onMapPickStart}
        onSubmit={onSearchSubmit}
        onAddressSelect={onAddressSelect}
        onCustomLandmarkSelect={onCustomLandmarkSelect}
        onDestinationReady={onDestinationReady}
        fromPlaceholder={activeService === 'Курьер' ? t("Откуда забрать?") : t("Откуда?")}
        toPlaceholder={activeService === 'Курьер' ? t("Куда доставить?") : t("Куда?")}
        title={searchMode === 'stop' ? t("Добавить заезд") : activeService === 'Курьер' ? t("Доставка") : t("Маршрут")}
      />

      {screenState === 'MAP_PICK' ? (
        <View style={styles.confirmMapPick}>
          <TouchableOpacity style={styles.zincMainBtn} onPress={() => void onMapPickConfirm()}>
            <Text style={styles.zincMainBtnText}>{t("Готово")}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {screenState === 'ORDER_SETUP' ? (
        <ConfirmationSheet
          serviceType={activeService === 'Курьер' ? 'courier' : 'taxi'}
          fromAddress={fromAddress}
          toAddress={toAddress}
          fromLocationPrecision={fromLocationPrecision}
          toLocationPrecision={toLocationPrecision}
          price={offeredPrice}
          setPrice={setPrice}
          rideQuote={rideQuote}
          onOrder={() => {
            void handleOrderPress();
          }}
          onEditAddress={onEditAddress}
          onSwipeDown={onOrderSetupClose}
          loading={loading}
          comment={comment}
          setComment={setComment}
          stops={stops}
          onAddStop={() => {
            if (!toAddress || !toCoord) {
              showAlert(t("Сначала укажите адрес"), t("Сначала выберите, куда едем, а потом добавляйте заезд."));
              return;
            }
            onRequestAddStop();
          }}
          isAddStopDisabled={!hasValidCoordinates(toCoord)}
          onRemoveStop={onRemoveStop}
          itemDescription={courierItemDescription}
          setItemDescription={setItemDescription}
          packageWeight={courierPackageWeight}
          setPackageWeight={setPackageWeight}
          packageSize={courierPackageSize}
          setPackageSize={setPackageSize}
        />
      ) : null}

      {screenState === 'SEARCHING' ? (
        activeRide || activeCourierOrder ? (
          isSearchingRide ? (
            <>
              <SearchingSheet
                onCancel={() => setCancelConfirmVisible(true)}
                onShowDetails={onShowSearchingDetails}
                title={activeService === 'Курьер' ? t("Ищем курьера...") : t("Ищем водителя")}
                currentPrice={
                  activeService === 'Курьер' ? null : Number(activeRide?.estimatedPrice) || null
                }
                onRaisePrice={activeService === 'Курьер' ? undefined : onRaiseRidePrice}
              />
              <SearchingDetailsSheet
                visible={showSearchingDetails}
                fromAddress={fromAddress}
                toAddress={toAddress}
                comment={comment}
                stops={stops}
                price={offeredPrice}
                onClose={onHideSearchingDetails}
              />
            </>
          ) : (
            <ActiveOrderSheet
              activeRide={activeRide}
              activeCourierOrder={activeCourierOrder}
              etaSeconds={etaSeconds}
              rideUnreadCount={rideUnreadCount}
              onCancel={() => setCancelConfirmVisible(true)}
              onOpenRideChat={onOpenRideChat}
            />
          )
        ) : (
          <SearchingSheet
            onCancel={() => setCancelConfirmVisible(true)}
            onShowDetails={onShowSearchingDetails}
            title={activeService === 'Курьер' ? t("Ищем курьера...") : t("Ищем водителя")}
          />
        )
      ) : null}

      {!activeRide && !activeCourierOrder && screenState === 'SEARCHING' ? (
        <SearchingDetailsSheet
          visible={showSearchingDetails}
          fromAddress={fromAddress}
          toAddress={toAddress}
          comment={comment}
          stops={stops}
          price={offeredPrice}
          onClose={onHideSearchingDetails}
        />
      ) : null}

      <Modal visible={cancelConfirmVisible} transparent animationType="fade" onRequestClose={() => setCancelConfirmVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{cancelTitle}</Text>
            <Text style={styles.modalBody}>{cancelDescription}</Text>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalSecondary} onPress={() => setCancelConfirmVisible(false)}>
                <Text style={styles.modalSecondaryText}>{t("Назад")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalDanger} onPress={() => void handleConfirmCancel()}>
                <Text style={styles.modalDangerText}>{t("Отменить")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={!!errorMessage} transparent animationType="fade" onRequestClose={() => setErrorMessage(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t("Ошибка")}</Text>
            <Text style={styles.modalBody}>{errorMessage}</Text>
            <TouchableOpacity style={styles.modalPrimary} onPress={() => setErrorMessage(null)}>
              <Text style={styles.modalPrimaryText}>{t("Понятно")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = themed(() => StyleSheet.create({
  confirmMapPick: { position: 'absolute', bottom: 50, left: 20, right: 20, zIndex: 100 },
  zincMainBtn: {
    backgroundColor: colors.surfaceInverse,
    minHeight: 60,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  zincMainBtnText: { color: colors.textInverse, fontSize: 18, fontWeight: '800' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modalCard: {
    backgroundColor: colors.surfaceSunken,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
  },
  modalTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 10,
  },
  modalBody: {
    color: colors.textSecondary,
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 18,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
  },
  modalSecondary: {
    flex: 1,
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSecondaryText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  modalDanger: {
    flex: 1,
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: colors.dangerDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalDangerText: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '800',
  },
  modalPrimary: {
    minHeight: 50,
    borderRadius: 16,
    backgroundColor: colors.surfaceInverse,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalPrimaryText: {
    color: colors.textInverse,
    fontSize: 15,
    fontWeight: '800',
  },
}));
