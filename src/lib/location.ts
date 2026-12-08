interface SavedLocation {
  lat: number;
  lng: number;
  label: string;
}

export function readLocation(userId?: string): SavedLocation | null {
  if (!userId) return null;
  try {
    const location = JSON.parse(localStorage.getItem('manos_location:' + userId) ?? 'null');
    return location && Number.isFinite(location.lat) && Number.isFinite(location.lng) && typeof location.label === 'string' ? location : null;
  } catch {
    return null;
  }
}

export function saveLocation(userId: string, location: SavedLocation) {
  localStorage.setItem('manos_location:' + userId, JSON.stringify(location));
}
