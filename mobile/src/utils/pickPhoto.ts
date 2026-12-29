import * as ImagePicker from 'expo-image-picker';

let pickerOpen = false;

/**
 * Opens the gallery and gives back the photo's uri, or null when nothing was
 * picked.
 *
 * No permission is asked: the system picker hands over only the chosen photo
 * and needs none, and asking first is what made the gallery slow to appear.
 * While it is opening, further taps are ignored; they used to queue up and
 * open the gallery a second time.
 */
export async function pickPhoto(aspect: [number, number], quality = 0.85): Promise<string | null> {
  if (pickerOpen) {
    return null;
  }
  pickerOpen = true;
  try {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect,
      quality,
    });
    return result.canceled ? null : (result.assets[0]?.uri ?? null);
  } finally {
    pickerOpen = false;
  }
}
