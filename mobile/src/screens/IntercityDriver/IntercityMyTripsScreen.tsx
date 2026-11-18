import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { IntercityDriverHub } from './IntercityDriverHub';

type Props = NativeStackScreenProps<RootStackParamList, 'IntercityMyTrips'>;

/** The driver's intercity, opened on the driver's own trips. */
export const IntercityMyTripsScreen: React.FC<Props> = () => <IntercityDriverHub initialTab="trips" />;
