/**
 * The "every second ride free" promo on a ride, as both apps show it. The
 * free part is paid to the driver by Zhetysu Go, so the passenger hands over
 * only `toPay`.
 */
export type RidePromoState =
  | 'PAID_COUNTED'
  | 'PAID_SKIPPED'
  | 'FREE'
  | 'FREE_DONE'
  | 'FREE_REVIEW'
  | 'FREE_REJECTED';

const FREE_STATES: RidePromoState[] = ['FREE', 'FREE_DONE', 'FREE_REVIEW', 'FREE_REJECTED'];

export function ridePayment(ride: {
  finalPrice?: number | string | null;
  estimatedPrice?: number | string | null;
  promoState?: RidePromoState | null;
  promoDiscount?: number | string | null;
} | null | undefined) {
  const price = Math.round(Number(ride?.finalPrice || ride?.estimatedPrice || 0));
  const isFree = !!ride?.promoState && FREE_STATES.includes(ride.promoState);
  const discount = isFree ? Math.min(price, Math.round(Number(ride?.promoDiscount || 0))) : 0;
  return { price, discount, toPay: Math.max(0, price - discount), isFree };
}
