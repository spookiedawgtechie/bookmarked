import { router, usePathname } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { getAppSetting, getCurrentlyReading } from '../lib/db';
import { EVENING_TONIGHT_KEY, eveningTonightEnabled, isEveningHour } from '../lib/tonight';

// A resume after this long counts as "opening the app" again. iOS often keeps
// a Home Screen web app suspended instead of relaunching it, so a 10:30 pm
// open may be a resume of a session that started in the morning.
const RESUME_AS_LAUNCH_MS = 30 * 60 * 1000;

/**
 * In the evening, an app launch that lands on the Shelf continues to Tonight
 * (if something is being read and the setting is on). Pushed, not replaced,
 * so Back still reaches the Shelf. Renders nothing.
 */
export function EveningLaunch() {
  const db = useSQLiteContext();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;

  useEffect(() => {
    let active = true;

    async function maybeOpenTonight() {
      if (!isEveningHour(new Date()) || pathRef.current !== '/') return;
      try {
        const [setting, reading] = await Promise.all([
          getAppSetting(db, EVENING_TONIGHT_KEY),
          getCurrentlyReading(db),
        ]);
        if (!active || !eveningTonightEnabled(setting) || reading.length === 0) return;
        if (pathRef.current === '/') router.push('/tonight');
      } catch {
        // Convenience only: never block the Shelf.
      }
    }

    void maybeOpenTonight();

    let hiddenAt: number | null = null;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        hiddenAt ??= Date.now();
        return;
      }
      const wasAwayLong = hiddenAt !== null && Date.now() - hiddenAt > RESUME_AS_LAUNCH_MS;
      hiddenAt = null;
      if (wasAwayLong) void maybeOpenTonight();
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, [db]);

  return null;
}
