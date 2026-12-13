/**
 * Returns a safe http(s) Google Maps URL for a trip.
 * Uses the user-provided exact Google Map link when valid, or generates a
 * Google Maps Directions link from pickupLocation to dropLocation.
 */
export function buildTripGoogleMapsUrl(
  customUrl?: string | null,
  pickupLocation?: string | null,
  dropLocation?: string | null
): string | null {
  const clean = (customUrl || '').trim();
  if (clean && /^https?:\/\//i.test(clean)) {
    return clean;
  }
  const dest = (dropLocation || '').trim();
  if (!dest) return null;
  const origin = (pickupLocation || 'Sri Sairam College of Engineering, Bengaluru').trim();
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(dest)}&travelmode=driving`;
}
