// Web: one CSS gradient from transparent to the page colour.
export function Fade({ color }: { color: string; height: number }) {
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        background: `linear-gradient(to bottom, transparent 0%, transparent 15%, ${color} 100%)`,
      }}
    />
  );
}
