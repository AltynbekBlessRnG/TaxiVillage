import { Linking } from 'react-native';
import { showAlert } from '../components/AppAlert';
import { t } from '../i18n';

/** Opens the phone dialer, or says why it can't (a tablet, an emulator). */
export async function callPhone(phone?: string | null): Promise<void> {
  if (!phone) {
    return;
  }
  const telUrl = `tel:${phone}`;
  const canOpen = await Linking.canOpenURL(telUrl).catch(() => false);
  if (!canOpen) {
    showAlert(t("Не удалось позвонить"), t("Наберите номер вручную: {0}", [phone]));
    return;
  }
  await Linking.openURL(telUrl).catch(() => null);
}
