import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { libraryContentStyle } from '../lib/layout';
import { perfReport, type PerfReport } from '../lib/perf';
import { useThemedStyles, type ThemeColors } from '../lib/theme';

// Hidden diagnostics page (not linked from the UI): open /perf on a device to
// read this launch's startup timeline. Numbers are ms since navigation began.
export default function PerfScreen() {
  const styles = useThemedStyles(createStyles);
  const [report, setReport] = useState<PerfReport>(() => perfReport());

  useEffect(() => {
    const timer = setTimeout(() => setReport(perfReport()), 500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[libraryContentStyle, styles.content]}>
      <Stack.Screen options={{ title: 'Startup timing' }} />
      <Text style={styles.label}>Milestones (ms since launch)</Text>
      {report.marks.map((mark) => (
        <Text key={mark.name} style={styles.row}>
          {String(mark.at).padStart(6)}  {mark.name}
        </Text>
      ))}
      {report.navigation && (
        <>
          <Text style={styles.label}>Document</Text>
          {Object.entries(report.navigation).map(([key, value]) => (
            <Text key={key} style={styles.row}>
              {String(value).padStart(6)}  {key}
            </Text>
          ))}
        </>
      )}
      <Text style={styles.label}>Slowest downloads</Text>
      {report.resources.map((resource, index) => (
        <Text key={`${resource.name}-${index}`} style={styles.row}>
          {String(resource.ms).padStart(6)} ms {resource.cached ? 'cache ' : `${resource.kb ?? '?'}KB `}
          {resource.name}
        </Text>
      ))}
      <Pressable
        style={styles.button}
        onPress={() => setReport(perfReport())}
        accessibilityRole="button"
      >
        <Text style={styles.buttonText}>Refresh</Text>
      </Pressable>
      <Text style={styles.hint}>
        Navigating here inside the app keeps the original launch numbers. For a true cold start,
        fully close the app and reopen it, then come back here.
      </Text>
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 16, paddingBottom: 40 },
    label: {
      color: colors.textDim,
      fontSize: 13,
      letterSpacing: 1,
      textTransform: 'uppercase',
      marginTop: 18,
      marginBottom: 6,
    },
    row: { color: colors.text, fontFamily: 'monospace', fontSize: 12, lineHeight: 18 },
    button: {
      marginTop: 20,
      minHeight: 44,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    buttonText: { color: colors.text, fontSize: 15, fontWeight: '600' },
    hint: { color: colors.textDim, fontSize: 13, lineHeight: 19, marginTop: 14 },
  });
