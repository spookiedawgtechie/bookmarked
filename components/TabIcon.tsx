import { SymbolView } from 'expo-symbols';
import type { ColorValue } from 'react-native';

export type TabIconName = 'tonight' | 'shelf' | 'search' | 'stats';

const SYMBOLS = {
  tonight: { ios: 'moon', android: 'bedtime', web: 'bedtime' },
  shelf: { ios: 'books.vertical', android: 'library_books', web: 'library_books' },
  search: { ios: 'magnifyingglass', android: 'search', web: 'search' },
  stats: { ios: 'chart.bar', android: 'bar_chart', web: 'bar_chart' },
} as const;

// Native: SF Symbols on iOS, Material Symbols on Android. The web build uses
// TabIcon.web.tsx instead (inline SVG, no icon font).
export function TabIcon({ name, color }: { name: TabIconName; color: ColorValue }) {
  return <SymbolView name={SYMBOLS[name]} size={22} tintColor={color} />;
}
