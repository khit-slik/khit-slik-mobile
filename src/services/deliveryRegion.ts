export const YANGON_REGION_CODE = 'yangon';

export function isOutsideYangon(deliveryRegion?: string | null): boolean {
  const region = deliveryRegion?.trim().toLowerCase();
  return Boolean(region && region !== YANGON_REGION_CODE);
}
