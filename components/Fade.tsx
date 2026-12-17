import { View } from 'react-native';

const BANDS = 14;

// Native: a dependency-free fade made of whole-pixel bands (no overlaps, so
// no visible seams). The web build uses Fade.web.tsx, a real CSS gradient.
export function Fade({ color, height }: { color: string; height: number }) {
  const band = Math.ceil(height / BANDS);
  return (
    <>
      {Array.from({ length: BANDS }, (_, i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: i * band,
            height: band,
            backgroundColor: color,
            opacity: Math.pow((i + 1) / BANDS, 1.6),
          }}
        />
      ))}
    </>
  );
}
