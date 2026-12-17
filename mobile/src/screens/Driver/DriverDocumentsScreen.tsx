import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput } from '../../theme/Typography';
import { ActivityIndicator, Image, Linking, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TouchableOpacity } from '../../components/Touchable';
import { ServiceScreen } from '../../components/ServiceScreen';
import * as ImagePicker from 'expo-image-picker';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { showAlert } from '../../components/AppAlert';
import { OptionPickerModal } from '../../components/OptionPickerModal';
import { colors, themed } from '../../theme/colors';
import { FadeInScreen } from '../../components/FadeInScreen';
import { formatPhoneInput } from '../../utils/phone';
import { t } from '../../i18n';

type UploadableDocumentType = 'DRIVER_LICENSE' | 'CAR_REGISTRATION' | 'COURIER_ID';
type DocumentSource = 'camera' | 'library';

type Props = NativeStackScreenProps<RootStackParamList, 'DriverDocuments'>;

interface DocumentItem {
  id: string;
  type: 'DRIVER_LICENSE' | 'CAR_REGISTRATION' | 'TAXI_LICENSE' | 'COURIER_ID' | 'OTHER';
  url: string;
  approved: boolean;
}

interface DriverDocumentsProfile {
  fullName?: string;
  user?: { phone?: string };
  car?: {
    make?: string;
    model?: string;
    color?: string;
    plateNumber?: string;
  };
  documents?: DocumentItem[];
}

const DOCUMENT_TYPES = themed(() => ({
  DRIVER_LICENSE: t("Водительское удостоверение"),
  CAR_REGISTRATION: t("СТС"),
  TAXI_LICENSE: t("Лицензия такси"),
  COURIER_ID: t("Удостоверение личности"),
  OTHER: t("Другой документ"),
} as const));

/** The documents a driver can upload here, and what each one is for. */
const UPLOADS: { type: UploadableDocumentType; why: string }[] = [
  { type: 'DRIVER_LICENSE', why: 'Для такси' },
  { type: 'CAR_REGISTRATION', why: 'Для такси и межгорода' },
  { type: 'COURIER_ID', why: 'Для доставки' },
];

export const DriverDocumentsScreen: React.FC<Props> = ({ navigation, route }) => {
  const focusCar = route.params?.focus === 'car';
  const scrollRef = useRef<ScrollViewInstance>(null);
  const didScrollToCarRef = useRef(false);
  const [profile, setProfile] = useState<DriverDocumentsProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploadingDoc, setUploadingDoc] = useState<string | null>(null);
  const [documentSourceFor, setDocumentSourceFor] = useState<UploadableDocumentType | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [fullName, setFullName] = useState('');
  const [carMake, setCarMake] = useState('');
  const [carModel, setCarModel] = useState('');
  const [carColor, setCarColor] = useState('');
  const [carPlate, setCarPlate] = useState('');

  const documents = useMemo(() => profile?.documents ?? [], [profile?.documents]);

  const loadProfile = useCallback(async () => {
    try {
      setLoading(true);
      const response = await apiClient.get('/drivers/profile');
      const nextProfile = response.data;
      setProfile(nextProfile);
      setFullName(nextProfile.fullName || '');
      setCarMake(nextProfile.car?.make || '');
      setCarModel(nextProfile.car?.model || '');
      setCarColor(nextProfile.car?.color || '');
      setCarPlate(nextProfile.car?.plateNumber || '');
    } catch {
      showAlert(t("Ошибка"), t("Не удалось загрузить документы водителя"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile().catch(() => null);
  }, [loadProfile]);

  const pickAndUploadDocument = useCallback(
    async (docType: UploadableDocumentType, source: DocumentSource) => {
      try {
        // Photographing the document is what people actually do - it is lying
        // on the table in front of them. Sending them to the gallery first
        // meant taking the picture in another app and coming back.
        const permissionResult =
          source === 'camera'
            ? await ImagePicker.requestCameraPermissionsAsync()
            : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (permissionResult.status !== 'granted') {
          showAlert(
            t("Ошибка"),
            source === 'camera'
              ? t("Нужен доступ к камере, чтобы сфотографировать документ")
              : t("Нужен доступ к галерее для загрузки документов"),
          );
          return;
        }

        const pickerOptions = {
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          aspect: [4, 3] as [number, number],
          quality: 0.8,
        };
        const result =
          source === 'camera'
            ? await ImagePicker.launchCameraAsync(pickerOptions)
            : await ImagePicker.launchImageLibraryAsync(pickerOptions);

        if (!result.canceled && result.assets[0]) {
          setUploadingDoc(docType);
          const formData = new FormData();
          formData.append('type', docType);
          formData.append('file', {
            uri: result.assets[0].uri,
            type: 'image/jpeg',
            name: `${docType}_${Date.now()}.jpg`,
          } as any);

          await apiClient.post('/drivers/documents', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
          });
          await loadProfile();
          showAlert(t("Готово"), t("Документ отправлен на проверку"));
        }
      } catch (error: any) {
        showAlert(t("Ошибка"), error?.response?.data?.message || t("Не удалось загрузить документ"));
      } finally {
        setUploadingDoc(null);
      }
    },
    [loadProfile],
  );

  // One button saves both the name and the car; only what changed is sent.
  const saveAll = useCallback(async () => {
    if (!fullName.trim()) {
      showAlert(t("Нужно имя"), t("Напишите, как вас показывать пассажирам."));
      return;
    }
    const car = [carMake, carModel, carColor, carPlate].map((value) => value.trim());
    const carTouched = car.some(Boolean);
    if (carTouched && car.some((value) => !value)) {
      showAlert(t("Машина не дописана"), t("Заполните марку, модель, цвет и госномер."));
      return;
    }
    const nameChanged = fullName.trim() !== (profile?.fullName || '');
    const carChanged =
      carTouched &&
      (car[0] !== (profile?.car?.make || '') ||
        car[1] !== (profile?.car?.model || '') ||
        car[2] !== (profile?.car?.color || '') ||
        car[3].toUpperCase() !== (profile?.car?.plateNumber || '').toUpperCase());
    if (!nameChanged && !carChanged) {
      if (focusCar) {
        navigation.goBack();
      }
      return;
    }
    setSavingProfile(true);
    try {
      if (nameChanged) {
        await apiClient.patch('/drivers/profile', { fullName: fullName.trim() });
      }
      if (carChanged) {
        await apiClient.post('/drivers/car', {
          make: car[0],
          model: car[1],
          color: car[2],
          plateNumber: car[3].toUpperCase(),
        });
      }
      if (focusCar) {
        // Came here only to add the car: go straight back to "Выйти на линию".
        navigation.goBack();
        return;
      }
      await loadProfile();
      showAlert(t("Сохранено"), carChanged ? t("Машина и имя обновлены.") : t("Имя обновлено."));
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось сохранить");
      showAlert(t("Ошибка"), Array.isArray(message) ? message.join(', ') : message);
    } finally {
      setSavingProfile(false);
    }
  }, [carColor, carMake, carModel, carPlate, focusCar, fullName, loadProfile, navigation, profile]);

  const field = (
    label: string,
    value: string,
    onChange: (next: string) => void,
    placeholder: string,
    extra?: { autoCapitalize?: 'characters' },
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textTertiary}
        accessibilityLabel={label}
        {...extra}
      />
    </View>
  );

  // Every upload this screen offers, plus anything else the admin attached.
  const rows = [
    ...UPLOADS.map((item) => ({ ...item, doc: documents.find((doc) => doc.type === item.type) })),
    ...documents
      .filter((doc) => !UPLOADS.some((item) => item.type === doc.type))
      .map((doc) => ({ type: null, why: '', doc })),
  ];

  return (
    <FadeInScreen>
    <ServiceScreen
      asSheet
      loading={loading && !profile}
      accentColor={colors.accent}
      title={t("Машина и документы")}
      scrollRef={scrollRef}
      footer={
        <TouchableOpacity
          style={[styles.saveButton, savingProfile && styles.disabledButton]}
          onPress={() => {
            saveAll().catch(() => null);
          }}
          disabled={savingProfile}
          accessibilityRole="button"
        >
          <Text style={styles.saveButtonText}>
            {savingProfile ? t("Сохраняем…") : focusCar ? t("Сохранить и вернуться") : t("Сохранить")}
          </Text>
        </TouchableOpacity>
      }
    >
      {field(t("Имя для пассажиров"), fullName, setFullName, t("Как вас показывать"))}
      <Text style={styles.note}>
        {t("Вход по номеру")}{" "}{profile?.user?.phone ? formatPhoneInput(profile.user.phone) : '—'}{t(". Сменить номер — через поддержку.")}</Text>

      <View
        onLayout={(event) => {
          if (focusCar && !didScrollToCarRef.current) {
            didScrollToCarRef.current = true;
            scrollRef.current?.scrollTo({ y: Math.max(event.nativeEvent.layout.y - 12, 0), animated: true });
          }
        }}
      >
        <Text style={styles.section}>{t("Машина")}</Text>
        {focusCar ? (
          <Text style={styles.focusHint}>{t("Осталось добавить машину — и можно выходить на линию.")}</Text>
        ) : null}
        <View style={styles.grid}>
          {field(t("Марка"), carMake, setCarMake, 'Toyota')}
          {field(t("Модель"), carModel, setCarModel, 'Camry')}
        </View>
        <View style={styles.grid}>
          {field(t("Цвет"), carColor, setCarColor, t("Белый"))}
          {field(t("Госномер"), carPlate, setCarPlate, '123 ABC 05', { autoCapitalize: 'characters' })}
        </View>
      </View>

      <Text style={styles.section}>{t("Документы")}</Text>
      <View style={styles.card}>
        {rows.map((row, index) => {
          const busy = row.type !== null && uploadingDoc === row.type;
          const name = row.type ? DOCUMENT_TYPES[row.type] : DOCUMENT_TYPES[row.doc!.type];
          return (
            <View key={row.doc?.id || row.type || index} style={[styles.docRow, index > 0 && styles.docDivider]}>
              {row.doc ? (
                <TouchableOpacity
                  style={styles.thumb}
                  onPress={() => Linking.openURL(row.doc!.url).catch(() => null)}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={t("Открыть фото: {0}", [name])}
                >
                  <Image source={{ uri: row.doc.url }} style={styles.thumbImage} />
                </TouchableOpacity>
              ) : (
                <View style={[styles.thumb, styles.thumbEmpty]}>
                  <Ionicons name="add" size={22} color={colors.sheetTextSecondary} />
                </View>
              )}
              <View style={styles.flex}>
                <Text style={styles.docName}>{name}</Text>
                {row.doc ? (
                  <View style={styles.docStatus}>
                    <View
                      style={[styles.dot, { backgroundColor: row.doc.approved ? colors.successBright : colors.warning }]}
                    />
                    <Text
                      style={[styles.docStatusText, { color: row.doc.approved ? colors.successText : colors.warningText }]}
                    >
                      {row.doc.approved ? t("Одобрен") : t("На проверке")}
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.docWhy}>{row.why}</Text>
                )}
              </View>
              {row.type ? (
                busy ? (
                  <ActivityIndicator color={colors.text} />
                ) : row.doc ? (
                  <TouchableOpacity
                    style={styles.round}
                    onPress={() => setDocumentSourceFor(row.type)}
                    disabled={uploadingDoc !== null}
                    accessibilityRole="button"
                    accessibilityLabel={t("Загрузить заново: {0}", [name])}
                  >
                    <Ionicons name="camera-outline" size={20} color={colors.text} />
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={styles.uploadChip}
                    onPress={() => setDocumentSourceFor(row.type)}
                    disabled={uploadingDoc !== null}
                    accessibilityRole="button"
                    accessibilityLabel={t("Загрузить: {0}", [name])}
                  >
                    <Text style={styles.uploadChipText}>{t("Загрузить")}</Text>
                  </TouchableOpacity>
                )
              ) : null}
            </View>
          );
        })}
      </View>
      <Text style={styles.note}>
        {t("Права и СТС проверяет администратор. После проверки пассажиры видят отметку «Документы проверены».")}</Text>

      <OptionPickerModal
        visible={documentSourceFor !== null}
        title={t("Как загрузить документ?")}
        options={[
          { label: t("Сфотографировать"), value: 'camera' },
          { label: t("Выбрать из галереи"), value: 'library' },
        ]}
        onSelect={(value) => {
          if (documentSourceFor) {
            void pickAndUploadDocument(documentSourceFor, value as DocumentSource);
          }
        }}
        onClose={() => setDocumentSourceFor(null)}
      />
    </ServiceScreen>
    </FadeInScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  disabledButton: { opacity: 0.55 },
  field: { flex: 1, marginBottom: 10 },
  label: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '600', marginBottom: 6, marginLeft: 4 },
  input: {
    minHeight: 54,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    paddingHorizontal: 16,
    color: colors.text,
    fontSize: 16,
    fontWeight: '600',
  },
  grid: { flexDirection: 'row', gap: 10 },
  note: { color: colors.sheetTextSecondary, fontSize: 13, lineHeight: 18, marginBottom: 8, paddingHorizontal: 4 },
  section: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 10, marginBottom: 10 },
  focusHint: { color: colors.accentText, fontSize: 14, fontWeight: '700', marginBottom: 10 },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  docDivider: { borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  thumb: {
    width: 52,
    height: 52,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbEmpty: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.sheetGrabber,
  },
  thumbImage: { width: '100%', height: '100%' },
  docName: { color: colors.text, fontSize: 15, fontWeight: '700' },
  docStatus: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  docStatusText: { fontSize: 14, fontWeight: '700' },
  docWhy: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 3 },
  round: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadChip: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadChipText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  saveButton: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.surfaceInverse,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonText: { color: colors.textInverse, fontSize: 16, fontWeight: '900' },
}));
