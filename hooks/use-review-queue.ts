"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  DueReviewItem,
  ReviewRating,
  SpacedReviewSummary,
} from "@/types/review";
import type { LearningMap, Bibble } from "@/types/map";
import { sampleMaps } from "@/data/sample-maps";
import { discoverReviews } from "@/lib/reviews/discovery";
import {
  REVIEW_CHANGE_EVENT,
  submitContentReview,
} from "@/lib/reviews/storage";
import { validateReviewCard } from "@/lib/reviews/content";
import { readReviewMaps } from "@/lib/reviews/sources";
import { useMapSession } from "@/components/auth/map-session-provider";

export function useReviewQueue() {
  const userId = useMapSession();
  const [ready, setReady] = useState(false);
  const [analytics, setAnalytics] = useState<{
    totalReviews: number;
    retention: number | null;
    nextDueAt: string | null;
  }>({ totalReviews: 0, retention: null, nextDueAt: null });
  const [dueItems, setDueItems] = useState<DueReviewItem[]>([]);
  const [summary, setSummary] = useState<SpacedReviewSummary>({
    dueCount: 0,
    overdueCount: 0,
    totalTrackedNodes: 0,
    nextDueAt: null,
  });
  const [activeMaps, setActiveMaps] = useState<LearningMap[]>([]);

  const loadData = useCallback(() => {
    if (typeof window === "undefined") return;

    const maps = readReviewMaps(window.localStorage, userId, sampleMaps);
    setActiveMaps(maps);

    const result = discoverReviews(window.localStorage, userId, maps);
    setAnalytics(result.analytics);
    setDueItems(result.items);
    setSummary(result.summary);
    setReady(true);
  }, [userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadData();
    }, 0);

    const handleReviewChange = () => loadData();
    window.addEventListener(REVIEW_CHANGE_EVENT, handleReviewChange);
    window.addEventListener("storage", handleReviewChange);
    window.addEventListener("bibble-storage-change", handleReviewChange);
    window.addEventListener("bibble-map-saved", handleReviewChange);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(REVIEW_CHANGE_EVENT, handleReviewChange);
      window.removeEventListener("storage", handleReviewChange);
      window.removeEventListener("bibble-storage-change", handleReviewChange);
      window.removeEventListener("bibble-map-saved", handleReviewChange);
    };
  }, [loadData]);

  const validateCard = useCallback((item: DueReviewItem) => validateReviewCard(item, userId, readReviewMaps(window.localStorage, userId, sampleMaps)), [userId]);
  const getCurrentCard = useCallback((item: DueReviewItem): DueReviewItem | null => {
    const maps = readReviewMaps(window.localStorage, userId, sampleMaps);
    const map = maps.find(map => map.id === item.mapId);
    if (!map) return null;
    const single = { ...map, bibbles: map.bibbles.filter(node => node.id === item.nodeId) };
    return discoverReviews(window.localStorage, userId, [single]).items.find(card => card.nodeId === item.nodeId) ?? null;
  }, [userId]);
  const submitCardReview = useCallback(
    (item: DueReviewItem, rating: ReviewRating, idempotencyKey: string) => {
      if (typeof window === "undefined") throw new Error("Review storage is unavailable");
      return submitContentReview(window.localStorage, userId, item, {
        mapId: item.mapId, nodeId: item.nodeId, nodeTitle: item.nodeTitle, mapTitle: item.mapTitle,
        rating, idempotencyKey, expectedContentRevision: item.contentRevision,
      }, readReviewMaps(window.localStorage, userId, sampleMaps));
    }, [userId],
  );

  const getBibbleDetails = useCallback(
    (mapId: string, nodeId: string): Bibble | null => {
      const targetMap = activeMaps.find((m) => m.id === mapId);
      if (!targetMap) return null;
      return targetMap.bibbles.find((b) => b.id === nodeId) ?? null;
    },
    [activeMaps],
  );

  return {
    analytics,
    ready,
    dueItems,
    summary,
    activeMaps,
    refresh: loadData,
    submitCardReview,
    validateCard,
    getCurrentCard,
    getBibbleDetails,
  };
}
