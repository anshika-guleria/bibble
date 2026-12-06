import { beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import type { LearningMap } from "@/types/map";
import { contentDigest, reviewContentRevision, validateReviewCard } from "./content";
import { discoverReviews } from "./discovery";
import { getDueReviews } from "./queue";
import { loadReview, setReviewIdentity, submitContentReview, submitReviewIdempotent, migrateGuestReviews } from "./storage";
import { readReviewMaps } from "./sources";
import { ReviewSessionManager } from "./session";
function memory(): Storage {
  const data = new Map<string, string>();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); }, removeItem: key => { data.delete(key); }, key: index => [...data.keys()][index] ?? null, clear: () => data.clear(), get length() { return data.size; } };
}
const fixture = (): LearningMap => ({ id: 'map', title: 'Map', description: 'Example', category: 'Study', accent: '#000', edges: [], bibbles: [{ id: 'node', title: 'Prompt', description: 'Question', notes: 'Original answer', resources: [{ id: 'r', label: 'Reference', url: 'https://example.test' }], status: 'completed', progress: 100, position: { x: 0, y: 0 } }] });
describe('content-fenced local reviews', () => {
  beforeEach(() => setReviewIdentity(undefined));
  it('matches independent SHA-256 fixtures, including Unicode and block boundaries', () => {
    for (const text of ['', 'abc', '😀Café', ...Array.from({ length: 130 }, (_, i) => 'x'.repeat(i) + '漢字')]) expect(contentDigest(text)).toBe(createHash('sha256').update(text).digest('hex'));
  });
  it('ignores layout and resource IDs but versions all displayed review content', () => {
    const map = fixture(), node = map.bibbles[0];
    const revision = reviewContentRevision(node);
    expect(reviewContentRevision({ ...node, position: { x: 900, y: 700 }, resources: node.resources?.map(r => ({ ...r, id: 'new-id' })) })).toBe(revision);
    for (const change of [{ title: 'Changed title' }, { description: 'Changed prompt' }, { notes: 'Changed answer' }, { resources: [] }]) expect(reviewContentRevision({ ...node, ...change })).not.toBe(revision);
  });
  it('rejects edits/deletion and identity changes without writing any schedule', () => {
    const storage = memory(), map = fixture(), card = discoverReviews(storage, 'u', [map]).items[0];
    const input = { mapId: card.mapId, nodeId: card.nodeId, rating: 'good' as const, idempotencyKey: 'attempt', expectedContentRevision: card.contentRevision };
    const edited = structuredClone(map); edited.bibbles[0].notes = 'Changed answer';
    expect(submitContentReview(storage, 'u', card, input, [edited])).toEqual({ status: 'stale', reason: 'changed' });
    expect(submitContentReview(storage, 'u', card, input, [])).toEqual({ status: 'stale', reason: 'deleted' });
    expect(submitContentReview(storage, null, card, input, [map])).toEqual({ status: 'stale', reason: 'identity' });
    setReviewIdentity('other');
    expect(submitContentReview(storage, 'u', card, input, [map])).toEqual({ status: 'stale', reason: 'identity' });
    expect(storage.length).toBe(0);
  });
  it('replays only the same revision/rating and resets a changed content interval while preserving history', () => {
    const storage = memory(), map = fixture();
    const card = discoverReviews(storage, 'u', [map]).items[0];
    const input = { mapId: 'map', nodeId: 'node', rating: 'easy' as const, idempotencyKey: 'first', expectedContentRevision: card.contentRevision, reviewedAt: '2026-01-01T00:00:00Z' };
    expect(submitContentReview(storage, 'u', card, input, [map]).status).toBe('accepted');
    expect(submitContentReview(storage, 'u', card, input, [map])).toMatchObject({ status: 'accepted', isDuplicate: true });
    expect(() => submitContentReview(storage, 'u', card, { ...input, rating: 'hard' }, [map])).toThrow(/reused/);
    map.bibbles[0].notes = 'Replacement answer';
    const before = storage.getItem('bibble-reviews-v1:u:record:map:node');
    const changed = getDueReviews(storage, 'u', [map], { now: new Date('2026-01-02') }).items[0];
    expect(changed).toBeDefined(); expect(changed.contentRevision).not.toBe(card.contentRevision);
    expect(storage.getItem('bibble-reviews-v1:u:record:map:node')).toBe(before);
    submitContentReview(storage, 'u', changed, { ...input, rating: 'good', idempotencyKey: 'second', expectedContentRevision: changed.contentRevision, reviewedAt: '2026-01-02T00:00:00Z' }, [map]);
    const record = loadReview(storage, 'u', 'map', 'node')!;
    expect(record.history).toHaveLength(2); expect(record.repetitions).toBe(1); expect(record.intervalDays).toBe(1);
  });
  it('migrates legacy records lazily, preserves namespace isolation, and treats clones as new cards', () => {
    const storage = memory(), map = fixture();
    submitReviewIdempotent(storage, null, { mapId: 'map', nodeId: 'node', rating: 'good', idempotencyKey: 'legacy', reviewedAt: '2026-01-01' });
    expect(migrateGuestReviews(storage, 'u')).toBe(1);
    expect(loadReview(storage, null, 'map', 'node')).toBeNull();
    const card = discoverReviews(storage, 'u', [map], new Date('2026-01-03')).items[0];
    expect(card.contentRevision).toBe(reviewContentRevision(map.bibbles[0]));
    submitContentReview(storage, 'u', card, { mapId: 'map', nodeId: 'node', rating: 'good', idempotencyKey: 'versioned', expectedContentRevision: card.contentRevision, reviewedAt: '2026-01-03' }, [map]);
    expect(loadReview(storage, 'u', 'map', 'node')?.contentRevision).toBe(card.contentRevision);
    expect(loadReview(storage, 'other', 'map', 'node')).toBeNull();
    const clone = { ...structuredClone(map), id: 'clone', bibbles: [{ ...map.bibbles[0], id: 'clone-node' }] };
    expect(discoverReviews(storage, 'u', [clone]).items[0].history).toEqual([]);
  });
  it('reads fresh edits and deletion tombstones from the correct storage namespace', () => {
    const storage = memory(), map = fixture();
    storage.setItem('bibble-maps:u', JSON.stringify([map]));
    expect(readReviewMaps(storage, 'u', [])[0].bibbles[0].notes).toBe('Original answer');
    map.bibbles[0].notes = 'Latest answer'; storage.setItem('bibble-maps:u', JSON.stringify([map]));
    expect(readReviewMaps(storage, 'u', [])[0].bibbles[0].notes).toBe('Latest answer');
    expect(readReviewMaps(storage, 'other', [])).toEqual([]);
    storage.setItem('bibble-deleted-maps:u', JSON.stringify(['map'])); expect(readReviewMaps(storage, 'u', [])).toEqual([]);
  });
  it('keeps session snapshots immutable and skips/refreshes without grading', () => {
    const storage = memory(), map = fixture(), card = discoverReviews(storage, 'u', [map]).items[0];
    const session = new ReviewSessionManager([card]); session.start();
    map.bibbles[0].notes = 'Updated'; card.contentSnapshot!.notes = 'Mutated source';
    expect(session.getCurrentItem()?.contentSnapshot?.notes).toBe('Original answer');
    const oldKey = session.getSubmissionKey(); expect(session.getSubmissionKey()).toBe(oldKey);
    const refreshed = discoverReviews(storage, 'u', [map]).items[0]; session.replaceCurrentItem(refreshed);
    expect(session.getSubmissionKey()).not.toBe(oldKey); expect(session.getState()).toBe('prompt');
    expect(validateReviewCard(session.getCurrentItem()!, 'u', [map])).toBeNull();
    session.skipCurrent(); expect(session.getAnalytics()).toMatchObject({ totalReviewed: 0, totalSteps: 0, cardsSkippedCount: 1 });
  });
});
