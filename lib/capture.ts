// react-native-view-shot pulls in html2canvas on web (~196 KB minified, ~12%
// of the old startup bundle) although only the recap poster uses it. A dynamic
// import lets Metro put it in a separate chunk on web that is fetched only when
// the recap screen opens. Native builds bundle it inline either way.
type ViewShotModule = typeof import('react-native-view-shot');

let pending: Promise<ViewShotModule> | null = null;

/**
 * Starts (or reuses) loading the capture library. The recap screen calls this
 * on mount so the module is ready before Share is tapped: iOS only allows the
 * share sheet shortly after the tap, so it must not wait on a download then.
 */
export function loadViewShot(): Promise<ViewShotModule> {
  if (!pending) {
    // Metro's import() returns a bare thenable (no .catch); adopt it into a
    // real Promise first.
    pending = Promise.resolve(import('react-native-view-shot')).catch((error: unknown) => {
      pending = null; // allow a retry, e.g. after coming back online
      throw error;
    });
  }
  return pending;
}
