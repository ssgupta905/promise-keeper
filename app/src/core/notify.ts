/**
 * Telling the owner once, and only once.
 *
 * The owner comment is the one thing Promise Keeper does that interrupts a person, so posting it
 * twice is the worst bug the app could have. Five different paths can notice the same change at the
 * same moment - the hourly recheck, Recheck now, Simulate slip, opening the panel or the page, and
 * the work-item-updated event - and two of them can run concurrently in different invocations.
 * `notifiedStatus` alone cannot stop that: it is read, then written, with a Jira call in between.
 *
 * So the comment is claimed first, under a key that names the promise and the exact status change,
 * in a table whose primary key makes the claim atomic. Whoever inserts the row first posts; everyone
 * else stands down. If posting then fails, the claim is released, so a retry can still get the
 * comment out - at-most-once while things are healthy, and not silently never when they are not.
 */
import type { PromiseStatus } from './types';

/**
 * The claim key: one promise, one transition. "p-abc123|NONE>AT_RISK" the first time a promise turns
 * at risk, "p-abc123|AT_RISK>LATE" when it later goes late. Keying on the transition and not just on
 * the promise is what lets a promise that goes at risk and later goes late raise two comments, while
 * the same transition seen twice raises one.
 */
export function notificationKey(promiseId: string, previous: PromiseStatus | undefined, next: PromiseStatus): string {
  return `${promiseId}|${previous ?? 'NONE'}>${next}`;
}

export interface PostOnceArgs<T> {
  key: string;
  /** Returns true only for the caller that created the claim. Must be atomic. */
  claim: (key: string) => Promise<boolean>;
  post: () => Promise<T>;
  /** Hands the claim back when posting failed, so a retry can take it. */
  release?: (key: string) => Promise<void>;
}

/**
 * Runs `post` only if this caller won the claim. Returns what `post` returned, or undefined when
 * someone else had already claimed it.
 */
export async function postOnce<T>({ key, claim, post, release }: PostOnceArgs<T>): Promise<T | undefined> {
  const mine = await claim(key);
  if (!mine) return undefined;
  try {
    return await post();
  } catch (error) {
    // The claim is only worth holding if the comment went out. Give it back and let the caller
    // (or the queue's retry) try again, rather than leaving the owner permanently uninformed.
    if (release) {
      try {
        await release(key);
      } catch (releaseError) {
        console.warn('Promise Keeper could not release a notification claim:', releaseError);
      }
    }
    throw error;
  }
}
