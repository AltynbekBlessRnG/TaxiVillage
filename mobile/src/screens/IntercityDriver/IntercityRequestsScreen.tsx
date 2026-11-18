import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { IntercityDriverHub } from './IntercityDriverHub';

type Props = NativeStackScreenProps<RootStackParamList, 'IntercityRequests'>;

/** The driver's intercity, opened on the passengers' requests. */
export const IntercityRequestsScreen: React.FC<Props> = () => <IntercityDriverHub initialTab="requests" />;
