// Shared visual language with the web client (web/src/style.css uses the same values).
export const colors = {
  bg: "#0B0F14",
  surface: "#131A22",
  surfaceRaised: "#1B2430",
  border: "#253041",
  borderStrong: "#33415A",
  text: "#E8EEF5",
  textMuted: "#8A97A8",
  textFaint: "#5D6A7B",
  accent: "#2EC4A6",
  accentText: "#05261F",
  accentSoft: "rgba(46,196,166,0.12)",
  danger: "#E5484D",
  dangerSoft: "rgba(229,72,77,0.12)",
  warning: "#F5A524",
  info: "#6AA9FF"
};

export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 };

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

export const type = {
  title: { fontSize: 28, fontWeight: "700" as const, color: colors.text, letterSpacing: -0.5 },
  heading: { fontSize: 18, fontWeight: "600" as const, color: colors.text },
  body: { fontSize: 15, color: colors.text },
  caption: { fontSize: 13, color: colors.textMuted },
  label: { fontSize: 12, fontWeight: "600" as const, color: colors.textMuted, letterSpacing: 0.8, textTransform: "uppercase" as const },
  mono: { fontSize: 20, color: colors.text, fontVariant: ["tabular-nums" as const], letterSpacing: 1 }
};
