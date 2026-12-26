/**
 * Asks the plugin for something, but never waits forever.
 *
 * If your phone sleeps or you switch apps, Homebridge can lose the reply. Without a limit,
 * the page would wait for it for good and never update again.
 */
export async function request(homebridge, path, params, limitMs) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Lost the connection for a moment. Check if it worked, then try again.')), limitMs);
  });
  try {
    return await Promise.race([homebridge.request(path, params), limit]);
  } finally {
    clearTimeout(timer);
  }
}
