/**
 * The "cashback on every second ride" promo on a ride. The passenger always
 * pays the driver the full price; Zhetysu Go then puts `cashback` on the
 * passenger's bonus balance.
 */
export type RidePromoState =
  | 'PAID_COUNTED'
  | 'PAID_SKIPPED'
  | 'CASHBACK'
  | 'CASHBACK_DONE'
  | 'CASHBACK_REVIEW'
  | 'CASHBACK_REJECTED';

const CASHBACK_STATES: RidePromoState[] = ['CASHBACK', 'CASHBACK_DONE', 'CASHBACK_REVIEW'];

export function rideCashback(ride: {
  finalPrice?: number | string | null;
  estimatedPrice?: number | string | null;
  promoState?: RidePromoState | null;
  promoCashback?: number | string | null;
} | null | undefined) {
  const price = Math.round(Number(ride?.finalPrice || ride?.estimatedPrice || 0));
  const isCashback = !!ride?.promoState && CASHBACK_STATES.includes(ride.promoState);
  const cashback = isCashback ? Math.min(price, Math.round(Number(ride?.promoCashback || 0))) : 0;
  return { price, cashback, isCashback: isCashback && cashback > 0 };
}
