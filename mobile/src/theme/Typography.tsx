import React, { forwardRef } from 'react';
import { isLoaded } from 'expo-font';
import {
  StyleSheet, Text as NativeText, TextInput as NativeInput,
  type StyleProp, type TextProps, type TextInputProps, type TextStyle,
  type TextInstance, type TextInputInstance,
} from 'react-native';

import Geologica from '../../assets/fonts/Geologica_400Regular.ttf';
import GeologicaMedium from '../../assets/fonts/Geologica_500Medium.ttf';
import GeologicaSemiBold from '../../assets/fonts/Geologica_600SemiBold.ttf';

export const fonts = {
  Geologica,
  GeologicaMedium,
  GeologicaSemiBold,
};

// Use one file per weight on both platforms. Native synthetic bold doubles
// the weight of an already bold face on some Android devices.
export function typeStyle(style: StyleProp<TextStyle>) {
  const flat = StyleSheet.flatten(style);
  if (flat?.fontFamily) return style;
  const weight = flat?.fontWeight;
  const size = weight === 'bold' ? 700 : Number(weight);
  const fontFamily = size >= 800 ? 'GeologicaSemiBold' : size >= 500 ? 'GeologicaMedium' : 'Geologica';
  if (!isLoaded(fontFamily)) return style;
  return [style, { fontFamily, fontWeight: 'normal' as const }];
}

export const Text = forwardRef<TextInstance, TextProps>(function Text({ style, ...props }, ref) {
  return <NativeText {...props} ref={ref} style={typeStyle(style)} />;
});

export type TextInput = TextInputInstance;
export const TextInput = forwardRef<TextInputInstance, TextInputProps>(function TextInput({ style, ...props }, ref) {
  return <NativeInput {...props} ref={ref} style={typeStyle(style)} />;
});
