// Tiny startup timeline for the web build. Each mark is milliseconds since
// the browser started navigating (performance.timeOrigin), so the numbers line
// up with the browser's own navigation/resource timings. Native ignores it.
//
// Read the timeline on any device at /perf, or from a console via
// `window.__bookmarkedPerf()`.

export type PerfMark = { name: string; at: number };

const marks: PerfMark[] = [];
const seen = new Set<string>();

function now(): number | null {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : null;
}

/** Records the first occurrence of a named milestone. Later calls are ignored. */
export function perfMark(name: string): void {
  if (seen.has(name)) return;
  const at = now();
  if (at === null) return;
  seen.add(name);
  marks.push({ name, at: Math.round(at) });
}

export type PerfReport = {
  marks: PerfMark[];
  navigation: Record<string, number> | null;
  resources: { name: string; ms: number; kb: number | null; cached: boolean }[];
};

export function perfReport(): PerfReport {
  let navigation: PerfReport['navigation'] = null;
  let resources: PerfReport['resources'] = [];
  if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
    const nav = performance.getEntriesByType('navigation')[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (nav) {
      navigation = {
        responseStart: Math.round(nav.responseStart),
        responseEnd: Math.round(nav.responseEnd),
        domContentLoaded: Math.round(nav.domContentLoadedEventEnd),
        load: Math.round(nav.loadEventEnd),
      };
    }
    resources = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      .filter((entry) => entry.duration > 20 || entry.transferSize > 50_000)
      .map((entry) => ({
        name: entry.name.replace(/^https?:\/\/[^/]+/, '').slice(-70),
        ms: Math.round(entry.duration),
        kb: entry.transferSize ? Math.round(entry.transferSize / 1024) : null,
        // transferSize 0 with a body means it came from a cache / service worker.
        cached: entry.transferSize === 0 && entry.decodedBodySize > 0,
      }))
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 15);
  }
  return { marks: [...marks].sort((a, b) => a.at - b.at), navigation, resources };
}

if (typeof window !== 'undefined') {
  (window as unknown as { __bookmarkedPerf: typeof perfReport }).__bookmarkedPerf = perfReport;
}

perfMark('js:bundle-evaluated');
