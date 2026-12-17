import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Text, typeStyle } from '../../theme/Typography';
import {
  KeyboardAvoidingView,
  Platform,
  View,
  StyleSheet,
  FlatList,
  ActivityIndicator,
} from 'react-native';
import { TouchableOpacity } from '../Touchable';
import BottomSheet, { BottomSheetTextInput, BottomSheetView } from '@gorhom/bottom-sheet';
import {
  formatGooglePredictionAddress,
  getGooglePlaceDetails,
  searchGooglePlaces,
} from '../../utils/googleMaps';
import { resolveAddressForPoint, searchPlaces } from '../../api/places';
import { loadRecentAddresses, saveRecentAddress, type RecentAddress } from '../../storage/recentAddresses';
import { showAlert } from '../../components/AppAlert';
import { Ionicons } from '@expo/vector-icons';
import { colors, themed } from '../../theme/colors';

// The pickup line on the map shows these while no address is known. They are
// prompts, not addresses: in the search field they must leave the field
// empty, or typing appends to them («Абая забрать?») and finds nothing.
const PICKUP_PROMPTS = new Set(['Откуда вас забрать?', 'Определяем адрес...']);
const editableAddress = (address: string) => (PICKUP_PROMPTS.has(address) ? '' : address);
import { t } from '../../i18n';

interface GooglePlacePrediction {
  place_id: string;
  description: string;
  structured_formatting?: {
    main_text?: string;
    secondary_text?: string;
  };
  /**
   * Set on results from our own village directory. Those already carry
   * coordinates, so selecting one must not go asking Google for details of a
   * place id Google has never heard of.
   */
  localPlace?: { lat: number; lng: number };
}

const PLACE_KIND_LABELS: Record<string, string> = themed(() => ({
  POI: t("Место в Ушарале"),
  STREET: t("Улица"),
  AREA: t("Местность"),
}));

interface Props {
  visible: boolean;
  initialField?: 'from' | 'to';
  mode: 'route' | 'stop';
  fromAddress: string;
  setFromAddress: (t: string) => void;
  toAddress: string;
  setToAddress: (t: string) => void;
  isStopSelectionMode: boolean;
  userLocation?: { lat: number; lng: number } | null;
  onClose: () => void;
  onMapPick: (field: 'from' | 'to' | 'stop') => void;
  onSubmit: () => void;
  onAddressSelect: (field: 'from' | 'to', address: string, lat: number, lng: number) => void;
  onDestinationReady?: () => void;
  onCustomLandmarkSelect?: (field: 'from' | 'to', address: string) => void;
  fromPlaceholder?: string;
  toPlaceholder?: string;
  title?: string;
}

export const SearchSheet: React.FC<Props> = ({
  visible,
  initialField = 'to',
  mode,
  fromAddress,
  setFromAddress,
  toAddress,
  setToAddress,
  isStopSelectionMode,
  userLocation,
  onClose,
  onMapPick,
  onSubmit,
  onAddressSelect,
  onDestinationReady,
  onCustomLandmarkSelect,
  fromPlaceholder = t("Откуда?"),
  toPlaceholder = t("Куда?"),
  title,
}) => {
  const [searchResults, setSearchResults] = useState<GooglePlacePrediction[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeField, setActiveField] = useState<'from' | 'to' | null>(null);
  const [recentAddresses, setRecentAddresses] = useState<RecentAddress[]>([]);
  const [stopAddress, setStopAddress] = useState('');
  const [fromInputValue, setFromInputValue] = useState(editableAddress(fromAddress));
  const [toInputValue, setToInputValue] = useState(toAddress);
  const fromInputRef = useRef<any>(null);
  const toInputRef = useRef<any>(null);
  const snapPoints = useMemo(() => ['86%'], []);

  useEffect(() => {
    if (!visible) {
      setActiveField(null);
      setSearchQuery('');
      setSearchResults([]);
      return;
    }

    const targetField = mode === 'stop' ? 'to' : initialField;
    setActiveField(targetField);
    setFromInputValue(editableAddress(fromAddress));
    setToInputValue(toAddress);
    setSearchQuery(
      targetField === 'from'
        ? editableAddress(fromAddress)
        : mode === 'stop'
        ? stopAddress
        : toAddress,
    );

    const timeoutId = setTimeout(() => {
      if (targetField === 'from') {
        fromInputRef.current?.focus?.();
      } else {
        toInputRef.current?.focus?.();
      }
    }, 150);

    return () => clearTimeout(timeoutId);
  }, [visible, initialField, mode, fromAddress, toAddress, stopAddress]);

  useEffect(() => {
    if (mode === 'stop') {
      setStopAddress('');
      setSearchQuery('');
      setActiveField('to');
      setTimeout(() => toInputRef.current?.focus?.(), 250);
    }
  }, [mode]);

  useEffect(() => {
    if (activeField !== 'from') {
      setFromInputValue(editableAddress(fromAddress));
    }
  }, [activeField, fromAddress]);

  useEffect(() => {
    if (mode === 'stop') {
      return;
    }

    if (activeField !== 'to') {
      setToInputValue(toAddress);
    }
  }, [activeField, mode, toAddress]);

  useEffect(() => {
    if (!activeField || searchQuery.trim().length >= 3) {
      return;
    }

    loadRecentAddresses()
      .then(setRecentAddresses)
      .catch(() => setRecentAddresses([]));
  }, [activeField, searchQuery]);

  const fetchSearchResults = useCallback(async (query: string) => {
    if (!query || query.length < 3) {
      setSearchResults([]);
      return;
    }
    setLoading(true);
    try {
      // Our own directory first, and it is asked in parallel so it costs no
      // extra wait. Google knows almost nothing about Usharal, so what the
      // village itself recorded is the better answer whenever it has one.
      const [localPlaces, googlePlaces] = await Promise.all([
        searchPlaces(query, userLocation),
        searchGooglePlaces(query, userLocation).catch(() => [] as GooglePlacePrediction[]),
      ]);

      const localResults: GooglePlacePrediction[] = localPlaces.map((place) => ({
        place_id: `local:${place.id}`,
        description: place.name,
        structured_formatting: {
          main_text: place.name,
          secondary_text: place.categoryLabel || PLACE_KIND_LABELS[place.kind] || 'Место в Ушарале',
        },
        localPlace: { lat: place.lat, lng: place.lng },
      }));

      setSearchResults([...localResults, ...googlePlaces]);
    } catch {
      setSearchResults([]);
    } finally {
      setLoading(false);
    }
  }, [userLocation]);

  const debouncedFetchSearchResults = useCallback(
    (query: string) => {
      const timeoutId = setTimeout(() => fetchSearchResults(query), 500);
      return () => clearTimeout(timeoutId);
    },
    [fetchSearchResults],
  );

  useEffect(() => debouncedFetchSearchResults(searchQuery), [searchQuery, debouncedFetchSearchResults]);

  const completeAddressSelection = async (
    field: 'from' | 'to',
    address: string,
    lat: number,
    lng: number,
  ) => {
    if (field === 'from') {
      setFromInputValue(address);
    } else if (isStopSelectionMode) {
      setStopAddress('');
    } else {
      setToInputValue(address);
    }

    onAddressSelect(field, address, lat, lng);
    await saveRecentAddress(address, lat, lng);
    setSearchQuery('');
    setSearchResults([]);
    setActiveField(null);

    if (field === 'to' && !isStopSelectionMode) {
      setTimeout(() => {
        onDestinationReady?.();
      }, 0);
    } else if (field === 'from') {
      if (!toAddress.trim()) {
        setTimeout(() => toInputRef.current?.focus?.(), 100);
      } else {
        setTimeout(onSubmit, 100);
      }
    } else if (isStopSelectionMode) {
      setTimeout(onSubmit, 100);
    }
  };

  const handleAddressSelect = async (feature: GooglePlacePrediction, field: 'from' | 'to') => {
    setLoading(true);
    try {
      if (feature.localPlace) {
        await completeAddressSelection(
          field,
          feature.description,
          feature.localPlace.lat,
          feature.localPlace.lng,
        );
        return;
      }

      const location = await getGooglePlaceDetails(feature.place_id);
      const shortAddress = formatGooglePredictionAddress(feature);
      await completeAddressSelection(field, shortAddress, location.lat, location.lng);
    } finally {
      setLoading(false);
    }
  };

  const handleRecentAddressSelect = async (item: RecentAddress) => {
    if (!activeField) {
      return;
    }

    await completeAddressSelection(activeField, item.address, item.lat, item.lng);
  };

  const handleUseCurrentLocation = async () => {
    if (!activeField || !userLocation) {
      return;
    }

    setLoading(true);
    try {
      const address = await resolveAddressForPoint(userLocation.lat, userLocation.lng);
      await completeAddressSelection(activeField, address, userLocation.lat, userLocation.lng);
    } finally {
      setLoading(false);
    }
  };

  const handleUseAsLandmark = () => {
    const normalized = searchQuery.trim();
    if (!activeField || !normalized || isStopSelectionMode) {
      return;
    }

    const selectedField = activeField;
    if (selectedField === 'from') {
      setFromInputValue(normalized);
    } else {
      setToInputValue(normalized);
    }
    onCustomLandmarkSelect?.(activeField, normalized);
    setSearchQuery('');
    setSearchResults([]);
    setActiveField(null);

    if (selectedField === 'to') {
      setTimeout(() => {
        onDestinationReady?.();
      }, 0);
      return;
    }

    if (toAddress.trim()) {
      setTimeout(onSubmit, 0);
      return;
    }

    setTimeout(() => {
      toInputRef.current?.focus?.();
    }, 100);
  };

  const handleFromSubmit = () => {
    if (toAddress.trim().length > 0) {
      onSubmit();
    } else {
      toInputRef.current?.focus?.();
    }
  };

  const handleToSubmit = () => {
    if (isStopSelectionMode && stopAddress.trim()) {
      showAlert(t("Выберите адрес"), t("Выберите адрес из подсказок или укажите точку на карте."));
      return;
    }
    onSubmit();
  };

  const renderCurrentLocationButton = () => {
    if (!activeField || !userLocation) {
      return null;
    }

    return (
      <TouchableOpacity style={styles.currentLocationButton} onPress={() => void handleUseCurrentLocation()}>
        <View style={styles.currentLocationTitleRow}>
          <Ionicons name="locate" size={16} color={colors.text} />
          <Text style={styles.currentLocationTitle}>{t("Текущее местоположение")}</Text>
        </View>
        <Text style={styles.currentLocationSubtitle}>{t("Определить адрес по вашей геопозиции")}</Text>
      </TouchableOpacity>
    );
  };

  const renderSuggestionItem = ({ item }: { item: GooglePlacePrediction }) => {
    const mainText = item.structured_formatting?.main_text || item.description;
    const subText = item.structured_formatting?.secondary_text || '';

    return (
      <TouchableOpacity style={styles.suggestionItem} onPress={() => void handleAddressSelect(item, activeField!)}>
        <Text style={styles.suggestionText}>{mainText}</Text>
        {subText ? <Text style={styles.suggestionSubText}>{subText}</Text> : null}
      </TouchableOpacity>
    );
  };

  const renderRecentItem = ({ item }: { item: RecentAddress }) => (
    <TouchableOpacity style={styles.suggestionItem} onPress={() => void handleRecentAddressSelect(item)}>
      <Text style={styles.suggestionText}>{item.address}</Text>
      <Text style={styles.suggestionSubText}>{t("Недавний адрес")}</Text>
    </TouchableOpacity>
  );

  const renderLandmarkFallback = () => {
    const normalized = searchQuery.trim();
    if (!activeField || isStopSelectionMode || normalized.length < 3) {
      return null;
    }

    return (
      <TouchableOpacity style={styles.landmarkButton} onPress={handleUseAsLandmark}>
        <Text style={styles.landmarkTitle}>{t("Использовать как ориентир")}</Text>
        <Text style={styles.landmarkValue} numberOfLines={2}>
          {normalized}
        </Text>
      </TouchableOpacity>
    );
  };

  const shouldShowRecent = activeField && searchQuery.trim().length < 3;

  if (!visible) {
    return null;
  }

  return (
    <View style={styles.overlay} pointerEvents="box-none">
      <BottomSheet
        index={0}
        snapPoints={snapPoints}
        enableDynamicSizing={false}
        enablePanDownToClose
        onClose={onClose}
        handleIndicatorStyle={styles.handle}
        backgroundStyle={styles.sheetBackground}
        keyboardBehavior="interactive"
        keyboardBlurBehavior="restore"
        android_keyboardInputMode="adjustResize"
      >
        <BottomSheetView style={styles.sheetContent}>
          <KeyboardAvoidingView
            style={styles.sheetFlex}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
          >
            <View style={styles.sheetHeader}>
              <TouchableOpacity
                onPress={onClose}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={t("Закрыть")}
              >
                <Ionicons name="close" size={24} color={colors.textTertiary} style={styles.closeBtn} />
              </TouchableOpacity>
              <Text style={styles.sheetTitle}>
                {title ?? (mode === 'stop' ? t("Добавить заезд") : t("Маршрут"))}
              </Text>
              <View style={{ width: 20 }} />
            </View>

            <View style={styles.inputContainer}>
              {mode === 'route' ? (
                <>
                  <View style={styles.inputRow}>
                    <BottomSheetTextInput
                      ref={fromInputRef}
                      style={typeStyle([styles.inputField, styles.inputFieldFlex])}
                      value={fromInputValue}
                      onChangeText={(text) => {
                        setFromInputValue(text);
                        setFromAddress(text);
                        if (activeField === 'from') {
                          setSearchQuery(text);
                        }
                      }}
                      onFocus={() => {
                        setActiveField('from');
                        setSearchQuery(fromInputValue);
                      }}
                      placeholder={fromPlaceholder}
                      placeholderTextColor={colors.textTertiary}
                      returnKeyType={toAddress.trim() ? 'done' : 'next'}
                      onSubmitEditing={handleFromSubmit}
                      blurOnSubmit={false}
                    />
                    <TouchableOpacity hitSlop={3} style={styles.mapPickButton} onPress={() => onMapPick('from')}>
                      <Text style={styles.mapPickButtonText}>{t("Карта")}</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.divider} />
                </>
              ) : null}

              <View style={styles.inputRow}>
                <BottomSheetTextInput
                  ref={toInputRef}
                  style={typeStyle([styles.inputField, styles.inputFieldFlex])}
                  placeholder={mode === 'stop' ? t("Адрес заезда...") : toPlaceholder}
                  placeholderTextColor={colors.textTertiary}
                  value={mode === 'stop' ? stopAddress : toInputValue}
                  onChangeText={(text) => {
                    if (isStopSelectionMode) {
                      setStopAddress(text);
                    } else {
                      setToInputValue(text);
                      setToAddress(text);
                    }
                    setSearchQuery(text);
                  }}
                  onFocus={() => {
                    setActiveField('to');
                    setSearchQuery(mode === 'stop' ? stopAddress : toInputValue);
                  }}
                  returnKeyType="done"
                  onSubmitEditing={handleToSubmit}
                />
                <TouchableOpacity hitSlop={3} style={styles.mapPickButton} onPress={() => onMapPick(mode === 'stop' ? 'stop' : 'to')}>
                  <Text style={styles.mapPickButtonText}>{t("Карта")}</Text>
                </TouchableOpacity>
              </View>
            </View>

            {activeField ? (
              <View style={styles.suggestionsContainer}>
                {loading ? (
                  <View style={styles.loadingContainer}>
                    <ActivityIndicator color={colors.info} size="small" />
                    <Text style={styles.loadingText}>{t("Поиск адресов...")}</Text>
                  </View>
                ) : shouldShowRecent ? (
                  <FlatList
                    data={recentAddresses}
                    renderItem={renderRecentItem}
                    keyExtractor={(item) => `${item.address}-${item.savedAt}`}
                    style={styles.suggestionsList}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    ListHeaderComponent={renderCurrentLocationButton}
                    ListEmptyComponent={<Text style={styles.noResultsText}>{t("Недавних адресов пока нет")}</Text>}
                  />
                ) : (
                  <FlatList
                    data={searchResults}
                    renderItem={renderSuggestionItem}
                    keyExtractor={(item) => item.place_id}
                    style={styles.suggestionsList}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    ListHeaderComponent={renderCurrentLocationButton}
                    ListEmptyComponent={
                      searchQuery.length >= 3 ? (
                        <View>
                          <Text style={styles.noResultsText}>{t("Адреса не найдены")}</Text>
                          {renderLandmarkFallback()}
                        </View>
                      ) : null
                    }
                  />
                )}
              </View>
            ) : null}
          </KeyboardAvoidingView>
        </BottomSheetView>
      </BottomSheet>
    </View>
  );
};

const styles = themed(() => StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 500,
    pointerEvents: 'box-none',
  },
  sheetBackground: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderWidth: 1,
    borderColor: colors.border,
  },
  handle: {
    backgroundColor: colors.surfaceRaised,
    width: 42,
  },
  sheetContent: {
    paddingHorizontal: 24,
    paddingBottom: 28,
  },
  sheetFlex: { flex: 1 },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 18 },
  sheetTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  closeBtn: { color: colors.textTertiary, fontSize: 24 },
  inputContainer: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  inputFieldFlex: { flex: 1 },
  inputField: { height: 50, color: colors.text, fontSize: 16 },
  mapPickButton: {
    minWidth: 74,
    minHeight: 38,
    backgroundColor: colors.surfaceInverse,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  mapPickButtonText: { color: colors.textInverse, fontSize: 13, fontWeight: '800' },
  divider: { height: 1, backgroundColor: colors.surfaceRaised, marginVertical: 4 },
  suggestionsContainer: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.border,
    maxHeight: 320,
  },
  suggestionsList: { paddingHorizontal: 12 },
  suggestionItem: { paddingVertical: 12, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  currentLocationButton: {
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  currentLocationTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  currentLocationTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  currentLocationSubtitle: { color: colors.textTertiary, fontSize: 12, marginTop: 4 },
  suggestionText: { color: colors.textMuted, fontSize: 15, fontWeight: '500' },
  suggestionSubText: { color: colors.textTertiary, fontSize: 12, marginTop: 4 },
  loadingContainer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', padding: 20 },
  loadingText: { color: colors.textTertiary, fontSize: 14, marginLeft: 8 },
  noResultsText: { color: colors.textTertiary, fontSize: 14, textAlign: 'center', padding: 20 },
  landmarkButton: {
    marginHorizontal: 12,
    marginBottom: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: colors.sheet,
    borderWidth: 1,
    borderColor: colors.border,
  },
  landmarkTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 6,
  },
  landmarkValue: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
}));
