// A forced deletion is asynchronous: for a moment after DeleteSecret answers,
// ListSecrets (with planned deletions) still returns the secret, looking just
// like one scheduled for deletion. The console waits it out before refreshing.

/** How long a forced deletion waits for the secret to leave the list, in milliseconds. */
const unlistedTimeoutMs = 30_000

/** How often it reads the list meanwhile, in milliseconds. */
const unlistedPollMs = 500

/**
 * Reads the list's names until `name` isn't among them. Returns whether it left
 * in time; gives up quietly at the deadline, since the deletion itself succeeded.
 */
export async function waitUntilUnlisted(
  name: string,
  listNames: () => Promise<string[]>,
  sleep: (ms: number) => Promise<void>,
  now: () => number = Date.now,
): Promise<boolean> {
  const deadline = now() + unlistedTimeoutMs
  while (true) {
    const names = await listNames()
    if (!names.includes(name)) return true
    if (now() >= deadline) return false
    await sleep(unlistedPollMs)
  }
}
