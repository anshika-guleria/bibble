import type { LearningMap } from "@/types/map";
import { normalizeLocalMapData } from "@/lib/maps/local-storage";
import { getUserScopedKey } from "@/lib/maps/storage-keys";
/** Re-read synchronously at reveal/grade, rather than trusting React's cached maps. */
export function readReviewMaps(storage: Storage, userId: string | null, samples: LearningMap[]): LearningMap[] {
  const mapsKey = getUserScopedKey("bibble-maps", userId);
  const rawMaps = storage.getItem(mapsKey), rawDeleted = storage.getItem(getUserScopedKey("bibble-deleted-maps", userId));
  const stored: unknown = rawMaps ? JSON.parse(rawMaps) : [];
  const deleted: unknown = rawDeleted ? JSON.parse(rawDeleted) : [];
  if (!Array.isArray(stored) || !Array.isArray(deleted)) throw new Error("Cannot verify current map storage");
  const maps = new Map(samples.map(map => [map.id, map]));
  for (const map of normalizeLocalMapData(mapsKey, stored) as LearningMap[]) maps.set(map.id, map);
  return [...maps.values()].filter(map => !deleted.includes(map.id));
}
