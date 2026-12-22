/**
 * Free ($0/month) on-device AI background removal using @imgly/background-removal.
 * Lazy-loaded via dynamic import only when a user uploads or snaps a photo,
 * so the main app bundle and launch speed stay fast.
 *
 * Returns a transparent PNG blob with the background removed, or null on failure
 * so uploads always degrade gracefully.
 */
export async function removeImageBackground(
  inputBlob: Blob,
  onProgress?: (key: string, current: number, total: number) => void
): Promise<Blob | null> {
  try {
    const mod = await import('@imgly/background-removal');
    const removeBackground = mod.removeBackground ?? mod.default;
    if (typeof removeBackground !== 'function') return null;

    const result = await removeBackground(inputBlob, {
      output: {
        format: 'image/png',
        quality: 0.9,
      },
      progress: onProgress,
    });
    return result instanceof Blob && result.size > 0 ? result : null;
  } catch {
    // Gracefully fall back to the original compressed photo if WASM/memory fails.
    return null;
  }
}
