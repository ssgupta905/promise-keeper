/**
 * The owner hears once. These tests run two rechecks against the same fake store at the same time
 * and prove exactly one comment comes out, which is the thing `notifiedStatus` on its own cannot
 * guarantee once a Jira call sits between reading it and writing it back.
 */
import { notificationKey, postOnce } from '../core/notify';

/**
 * Stands in for the `pk_notifications` table: an insert against a primary key. The await before the
 * set is the point - it is the window a read-then-write implementation would lose the race in, and
 * this fake still only ever hands the key to one caller, exactly as a unique index does.
 */
function fakeClaimStore() {
  const held = new Set<string>();
  let claimCalls = 0;
  return {
    held,
    get claimCalls() {
      return claimCalls;
    },
    claim: async (key: string): Promise<boolean> => {
      claimCalls += 1;
      const isNew = !held.has(key);
      if (isNew) held.add(key);
      await Promise.resolve();
      return isNew;
    },
    release: async (key: string): Promise<void> => {
      held.delete(key);
    },
  };
}

describe('notificationKey', () => {
  it('names the promise and the exact change', () => {
    expect(notificationKey('p-1', undefined, 'AT_RISK')).toBe('p-1|NONE>AT_RISK');
    expect(notificationKey('p-1', 'AT_RISK', 'LATE')).toBe('p-1|AT_RISK>LATE');
  });

  it('separates two promises that make the same move', () => {
    expect(notificationKey('p-1', 'ON_TRACK', 'AT_RISK')).not.toBe(notificationKey('p-2', 'ON_TRACK', 'AT_RISK'));
  });

  it('lets a promise that goes at risk and later goes late raise two comments', () => {
    expect(notificationKey('p-1', undefined, 'AT_RISK')).not.toBe(notificationKey('p-1', 'AT_RISK', 'LATE'));
  });
});

describe('postOnce', () => {
  it('posts once when two rechecks see the same change at the same time', async () => {
    const store = fakeClaimStore();
    const posted: string[] = [];
    const key = notificationKey('p-1', undefined, 'AT_RISK');
    const recheck = () =>
      postOnce({
        key,
        claim: store.claim,
        post: async () => {
          await Promise.resolve();
          posted.push(key);
          return 'comment-id';
        },
      });

    const [first, second] = await Promise.all([recheck(), recheck()]);

    expect(posted).toHaveLength(1);
    expect(store.claimCalls).toBe(2);
    expect([first, second].filter((r) => r === 'comment-id')).toHaveLength(1);
    expect([first, second].filter((r) => r === undefined)).toHaveLength(1);
  });

  it('posts once when five paths all fire together', async () => {
    const store = fakeClaimStore();
    let posts = 0;
    const key = notificationKey('p-1', 'ON_TRACK', 'AT_RISK');
    const results = await Promise.all(
      ['hourly', 'recheck-now', 'simulate-slip', 'panel-open', 'event'].map(() =>
        postOnce({
          key,
          claim: store.claim,
          post: async () => {
            posts += 1;
            return posts;
          },
        }),
      ),
    );
    expect(posts).toBe(1);
    expect(results.filter((r) => r !== undefined)).toHaveLength(1);
  });

  it('still posts a different change on the same promise', async () => {
    const store = fakeClaimStore();
    const posted: string[] = [];
    const run = (previous: 'AT_RISK' | undefined, next: 'AT_RISK' | 'LATE') =>
      postOnce({
        key: notificationKey('p-1', previous, next),
        claim: store.claim,
        post: async () => {
          posted.push(next);
          return next;
        },
      });

    await run(undefined, 'AT_RISK');
    await run('AT_RISK', 'LATE');
    expect(posted).toEqual(['AT_RISK', 'LATE']);
  });

  it('hands the claim back when posting fails, so a retry still tells the owner', async () => {
    const store = fakeClaimStore();
    const key = notificationKey('p-1', undefined, 'AT_RISK');
    let attempts = 0;
    const flaky = () =>
      postOnce({
        key,
        claim: store.claim,
        release: store.release,
        post: async () => {
          attempts += 1;
          if (attempts === 1) throw new Error('Jira was briefly unavailable');
          return 'comment-id';
        },
      });

    await expect(flaky()).rejects.toThrow('Jira was briefly unavailable');
    expect(store.held.has(key)).toBe(false);
    await expect(flaky()).resolves.toBe('comment-id');
    expect(attempts).toBe(2);
  });

  it('does not keep retrying once the comment is out', async () => {
    const store = fakeClaimStore();
    const key = notificationKey('p-1', undefined, 'AT_RISK');
    let posts = 0;
    const run = () => postOnce({ key, claim: store.claim, release: store.release, post: async () => ++posts });
    await run();
    await run();
    await run();
    expect(posts).toBe(1);
  });
});
