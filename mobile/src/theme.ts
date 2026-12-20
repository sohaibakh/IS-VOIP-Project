// Same look as the web client (web/src/style.css): beige paper, near-black blocks, sand panels, heavy type.
export const colors = {
  paper: "#F4F0EA",
  sand: "#E6DFD4",
  ink: "#0D0D0D",
  inkSoft: "#5C564C",
  line: "#8C867D",
  danger: "#C2352B",
  dangerText: "#A3261D",
  dangerSoft: "#F3DCD5",
  onDarkSoft: "#B8B1A6",
  errorOnDark: "#FFB4A8"
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

/** Page margin, shared by every screen so edges line up. */
export const gutter = 20;

/** Android's built-in heavy Roboto. The web client asks for Archivo Black / Arial Black. */
const heavy = "sans-serif-black";

// No colours here: the same styles are used on paper and on ink.
export const type = {
  display: { fontFamily: heavy, fontSize: 56, lineHeight: 56, letterSpacing: -2.2 },
  displaySm: { fontFamily: heavy, fontSize: 38, lineHeight: 42, letterSpacing: -1.2 },
  title: { fontFamily: heavy, fontSize: 27, lineHeight: 32, letterSpacing: -0.7 },
  heavy: { fontFamily: heavy },
  heading: { fontSize: 20, lineHeight: 25, fontWeight: "700" as const, letterSpacing: -0.2 },
  lead: { fontSize: 18, lineHeight: 26, fontWeight: "600" as const },
  strong: { fontSize: 16, lineHeight: 23, fontWeight: "600" as const },
  body: { fontSize: 16, lineHeight: 24 },
  small: { fontSize: 14, lineHeight: 20 }
};
