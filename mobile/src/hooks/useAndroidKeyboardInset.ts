import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * How much of the bottom the Android keyboard covers, 0 when it is closed.
 *
 * The app draws edge to edge, so Android no longer shrinks the window for the
 * keyboard, and KeyboardAvoidingView guessed the height wrong: the field went
 * under the keyboard, or stayed lifted with an empty band after it closed.
 * Reading the keyboard's own events is exact both ways. iOS keeps
 * KeyboardAvoidingView, which handles it there.
 */
export function useAndroidKeyboardInset(): number {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }
    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      setInset(event.endCoordinates.height);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setInset(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return inset;
}
