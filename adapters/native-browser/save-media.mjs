// Host-specific helper, not a standalone Playwright executable.
// Paste into the authorized browser host's JS session (omit export keywords),
// or import it if that host explicitly supports local modules.
export async function inspectPlayers(tab) {
  const players = tab.playwright.locator('video');
  return {
    nativeAvailable: typeof players.downloadMedia === 'function',
    players: await players.evaluateAll(list => list.map((v, index) => {
      const r = v.getBoundingClientRect();
      return { index, duration: v.duration, width: v.videoWidth, height: v.videoHeight,
        ready: v.readyState, visible: r.width > 0 && r.height > 0, paused: v.paused };
    }))
  };
}

export async function saveReviewedVideo(tab, review) {
  // These fields are the host's verified evidence, not automatic permission.
  if (!review || review.savePermitted !== true || !review.sourceEvidence?.trim() ||
      !review.audioEvidence?.trim() || !['nonmusical_original','verified_video_only'].includes(review.audioReview))
    throw new Error('SOURCE_NOT_REVIEWED');
  if (typeof review.videoId !== 'string' || !/^\d{15,22}$/.test(review.videoId) ||
      !Number.isFinite(review.duration) || review.duration <= 0 ||
      !Number.isInteger(review.width) || review.width <= 0 || !Number.isInteger(review.height) || review.height <= 0)
    throw new Error('INVALID_REVIEW');
  const expected = `https://www.douyin.com/video/${review.videoId}`;
  const actual = typeof tab.url === 'function' ? new URL(await tab.url()) : null;
  if (!actual || actual.origin + actual.pathname !== expected)
    throw new Error('SOURCE_PAGE_MISMATCH');
  const states = await inspectPlayers(tab);
  if (!states.nativeAvailable) throw new Error('NATIVE_DOWNLOAD_UNAVAILABLE');
  const candidates = states.players.filter(v => v.visible && v.ready >= 2 &&
    v.width === review.width && v.height === review.height && Math.abs(v.duration-review.duration) <= 0.25);
  if (candidates.length !== 1) throw new Error('PLAYER_NOT_UNIQUE_OR_READY');
  const player = tab.playwright.locator('video').nth(candidates[0].index);
  const fresh = await player.evaluate(v => {const r=v.getBoundingClientRect();return {duration:v.duration,width:v.videoWidth,height:v.videoHeight,ready:v.readyState,visible:r.width>0&&r.height>0};});
  if (!fresh.visible || fresh.ready<2 || fresh.width!==review.width || fresh.height!==review.height || Math.abs(fresh.duration-review.duration)>0.25) throw new Error('PLAYER_CHANGED');
  if (typeof player.downloadMedia !== 'function') throw new Error('NATIVE_DOWNLOAD_UNAVAILABLE');
  // Current Dot host uses timeout, not timeoutMs. Follow the actual host's docs.
  const result = await player.downloadMedia({timeout:45000});
  const path = typeof result === 'string' ? result : typeof result?.path === 'function' ? await result.path() : result?.path;
  if (typeof path !== 'string' || !path.trim()) throw new Error('NO_LOCAL_FILE_PATH');
  // Do not log paths from private sessions into a public repository.
  return { status:'saved_pending_qc', path, videoId:review.videoId, duration:review.duration };
}
