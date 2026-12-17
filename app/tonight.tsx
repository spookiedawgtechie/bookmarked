import { Redirect } from 'expo-router';

// Tonight is now the home tab. Keep the old /tonight address working for
// bookmarks and Home Screen shortcuts made before the redesign.
export default function TonightRedirect() {
  return <Redirect href="/" />;
}
