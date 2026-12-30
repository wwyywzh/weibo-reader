import type { SyncResultDto, SubscriptionDto } from "../../shared/types";
import {
  getExistingMids,
  getSetting,
  insertPostsBatch,
  insertSyncLog,
  listSubscriptionsDueForSync,
  setSetting,
  updateSubscriptionSyncError,
  updateSubscriptionSyncSuccess,
} from "../db/queries";
import { fetchUserPosts, fetchUserProfile } from "./client";

const SYNC_LOCK_KEY = "sync_lock_until";
const SYNC_LOCK_TTL_MS = 60_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface SingleSyncResult {
  newPostsCount: number;
  lastPostId: string | null;
}

export async function syncSingleSubscription(
  db: D1Database,
  subscription: SubscriptionDto,
  options?: { refreshProfile?: boolean; maxExtendCalls?: number }
): Promise<SingleSyncResult> {
  const uid = subscription.weiboUid;
  let containerId = subscription.containerId ?? `107603${uid}`;
  let profile: Awaited<ReturnType<typeof fetchUserProfile>> | null = null;

  if (options?.refreshProfile || !subscription.containerId) {
    try {
      profile = await fetchUserProfile(uid, db);
      containerId = profile.containerId ?? `107603${uid}`;
    } catch (err) {
      // Some accounts (empty tabsInfo) have flaky profile endpoints while the
      // timeline container itself is fetchable; keep syncing via known containerId.
      console.warn(
        JSON.stringify({
          message: "fetchUserProfile failed during sync, falling back to container timeline",
          uid,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      profile = null;
    }
  }

  // First fetch the raw post list using a lightweight existing-MID lookup so we
  // only call `/statuses/extend` for genuinely new posts.
  const firstPass = await fetchUserPosts(uid, containerId, db, new Set(), {
    maxExtendCalls: 0,
  });

  const existingMids = await getExistingMids(db, firstPass.seenMids);
  const newPostStubs = firstPass.posts.filter((p) => !existingMids.has(p.mid));

  // If any new post is long-text, re-fetch with extend enabled for non-existing mids only.
  const needsExtend = newPostStubs.some(
    (p) => p.isLongText || Boolean(p.retweeted?.isLongText)
  );

  let postsToInsert = newPostStubs;
  if (needsExtend && (options?.maxExtendCalls ?? 5) > 0) {
    const detailed = await fetchUserPosts(uid, containerId, db, existingMids, {
      maxExtendCalls: options?.maxExtendCalls ?? 5,
    });
    postsToInsert = detailed.posts;
  }

  const inserted = await insertPostsBatch(db, postsToInsert);
  const lastPostId = firstPass.seenMids[0] ?? subscription.lastPostId ?? null;

  await updateSubscriptionSyncSuccess(db, uid, profile, lastPostId);
  return { newPostsCount: inserted, lastPostId };
}

export async function syncBatchSubscriptions(
  db: D1Database,
  options: { triggerType: "cron" | "manual"; maxBatch?: number }
): Promise<SyncResultDto> {
  const now = Date.now();
  const lockRaw = await getSetting(db, SYNC_LOCK_KEY);
  const lockUntil = lockRaw ? Number(lockRaw) : 0;
  if (Number.isFinite(lockUntil) && lockUntil > now) {
    return {
      checkedCount: 0,
      newPostsCount: 0,
      failedCount: 0,
      errors: [],
      skippedLocked: true,
    };
  }

  await setSetting(db, SYNC_LOCK_KEY, String(now + SYNC_LOCK_TTL_MS));
  const startedAt = Date.now();
  const maxBatch = options.maxBatch ?? (options.triggerType === "cron" ? 8 : 12);
  let checkedCount = 0;
  let newPostsCount = 0;
  let failedCount = 0;
  const errors: Array<{ uid: string; name?: string; error: string }> = [];

  try {
    const due = await listSubscriptionsDueForSync(db, maxBatch);
    for (let i = 0; i < due.length; i++) {
      const sub = due[i];
      if (i > 0) await sleep(300);
      checkedCount++;
      try {
        const res = await syncSingleSubscription(db, sub, {
          refreshProfile: !sub.containerId || i === 0,
          maxExtendCalls: 3,
        });
        newPostsCount += res.newPostsCount;
      } catch (err) {
        failedCount++;
        const message = err instanceof Error ? err.message : String(err);
        errors.push({ uid: sub.weiboUid, name: sub.screenName, error: message });
        await updateSubscriptionSyncError(db, sub.weiboUid, message);
      }
    }

    const finishedAt = Date.now();
    const errorSummary =
      errors.length > 0
        ? errors.map((e) => `${e.name ?? e.uid}: ${e.error}`).join("；")
        : null;

    await insertSyncLog(db, {
      triggerType: options.triggerType,
      startedAt,
      finishedAt,
      checkedCount,
      newPostsCount,
      failedCount,
      errorSummary,
    });

    console.log(
      JSON.stringify({
        message: "weibo sync batch completed",
        triggerType: options.triggerType,
        checkedCount,
        newPostsCount,
        failedCount,
        durationMs: finishedAt - startedAt,
      })
    );

    return { checkedCount, newPostsCount, failedCount, errors };
  } finally {
    await setSetting(db, SYNC_LOCK_KEY, "0");
  }
}
