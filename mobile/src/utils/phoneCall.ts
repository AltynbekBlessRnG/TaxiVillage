import { Linking } from 'react-native';
import { showAlert } from '../components/AppAlert';

/** Opens the phone dialer, or says why it can't (a tablet, an emulator). */
export async function callPhone(phone?: string | null): Promise<void> {
  if (!phone) {
    return;
  }
  const telUrl = `tel:${phone}`;
  const canOpen = await Linking.canOpenURL(telUrl).catch(() => false);
  if (!canOpen) {
    showAlert('Не удалось позвонить', `Наберите номер вручную: ${phone}`);
    return;
  }
  await Linking.openURL(telUrl).catch(() => null);
}
