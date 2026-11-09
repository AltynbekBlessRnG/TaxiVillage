import { Easing } from 'react-native';

/**
 * Side drawers open with a decelerating curve and close a little faster with
 * an accelerating one. The default ease-in-out made both directions start
 * sluggish and end abruptly, which is what read as jerky.
 */
export function drawerTiming(open: boolean, reduceMotion: boolean, toValue: number) {
  return {
    toValue,
    duration: reduceMotion ? 0 : open ? 300 : 220,
    easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.quad),
    useNativeDriver: true,
  };
}
