import type { ColorValue } from 'react-native';
import type { TabIconName } from './TabIcon';

// On web, expo-symbols draws Material Symbols from a 956 KB icon font
// (427 KB gzipped) that has to be downloaded and parsed on every cold start
// just to show these three glyphs, and the icons stay blank until it loads.
// The same Material icons as inline SVG paths cost a few hundred bytes.
// Paths: Material Icons (Apache License 2.0).
const PATHS: Record<TabIconName, string> = {
  tonight:
    'M12.34 2.02C6.59 1.82 2 6.42 2 12c0 5.52 4.48 10 10 10 3.71 0 6.93-2.02 8.66-5.02-7.51-.25-12.09-8.43-8.32-14.96z',
  shelf:
    'M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-1 9H9V9h10v2zm-4 4H9v-2h6v2zm4-8H9V5h10v2z',
  search:
    'M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  stats: 'M5 9.2h3V19H5zM10.6 5h2.8v14h-2.8zm5.6 8H19v6h-2.8z',
};

export function TabIcon({ name, color }: { name: TabIconName; color: ColorValue }) {
  return (
    <svg width={22} height={22} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} fill={String(color)} />
    </svg>
  );
}
