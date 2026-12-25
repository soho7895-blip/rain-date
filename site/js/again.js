/**
 * Try a read again when it fails at once: a web host can answer 503 for a moment.
 * A slow failure is not repeated, so nobody waits twice. Never use it for a change.
 *
 * :param read: Does the read and returns a promise.
 * :param waits: Milliseconds to wait before each further try.
 */
export async function again(read, waits = [800, 2500]) {
  for (const wait of [...waits, null]) {
    const start = Date.now();
    try {
      return await read();
    } catch (error) {
      if (wait === null || Date.now() - start > 5000) throw error;
      await new Promise(resolve => setTimeout(resolve, wait));
    }
  }
}
