import { Tabs } from 'expo-router';
import { Platform } from 'react-native';
import { TabIcon } from '../../components/TabIcon';
import { useTheme } from '../../lib/theme';

export default function TabsLayout() {
  const { colors } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTitleStyle: { color: colors.text },
        headerTitleAlign: Platform.OS === 'web' ? 'center' : undefined,
        tabBarStyle: {
          backgroundColor: colors.bg,
          borderTopColor: colors.border,
          ...(Platform.OS === 'web'
            ? {
                width: '92%',
                maxWidth: 720,
                alignSelf: 'center',
                marginBottom: 12,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 16,
                overflow: 'hidden' as const,
              }
            : null),
        },
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textDim,
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Tonight',
          headerShown: false,
          tabBarAccessibilityLabel: 'Tonight',
          tabBarIcon: ({ color }) => (
            <TabIcon name="tonight" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="library"
        options={{
          title: 'Library',
          headerShown: false,
          tabBarAccessibilityLabel: 'Library and search',
          tabBarIcon: ({ color }) => (
            <TabIcon name="shelf" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="stats"
        options={{
          title: 'Stats',
          tabBarAccessibilityLabel: 'Reading statistics',
          tabBarIcon: ({ color }) => (
            <TabIcon name="stats" color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
