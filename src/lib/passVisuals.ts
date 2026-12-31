import type { AnyPassKind } from "./types.ts";

export interface PassVisualTheme {
  kind: AnyPassKind;
  /** Distinct motif identifier for tests & documentation. */
  motif:
    | "open-book-beacon"
    | "acoustic-waves"
    | "wax-seal-ribbon"
    | "blueprint-spark"
    | "university-shield";
  /** Deep primary colour (passes WCAG AA contrast on light ivory surfaces). */
  primary: string;
  /** Secondary highlight colour used inside the illustration. */
  accent: string;
  /** Soft paper-tinted background for the emblem badge and subtle accents. */
  surface: string;
  /** Hairline border colour matching the surface. */
  border: string;
  /** Subtle top accent bar colour for pass cards. */
  stripe: string;
  /** Plain-language visual description for documentation / standalone img alt. */
  altDescription: string;
}

export const PASS_VISUAL_THEMES: Record<AnyPassKind, PassVisualTheme> = {
  publishing: {
    kind: "publishing",
    motif: "open-book-beacon",
    primary: "#174B41",
    accent: "#DF6131",
    surface: "#EBF4EE",
    border: "#BFD6C8",
    stripe: "#174B41",
    altDescription: "Open forest-green book beneath a rising burnt-orange sun",
  },
  voice: {
    kind: "voice",
    motif: "acoustic-waves",
    primary: "#155462",
    accent: "#D97724",
    surface: "#E7F3F5",
    border: "#B7D4DC",
    stripe: "#155462",
    altDescription: "Studio voice microphone with radiating amber sound waves",
  },
  certificates: {
    kind: "certificates",
    motif: "wax-seal-ribbon",
    primary: "#6B2D3E",
    accent: "#C88A2B",
    surface: "#F6ECEE",
    border: "#DEC0C8",
    stripe: "#6B2D3E",
    altDescription: "Gold fluted wax seal with burgundy ribbons and verification mark",
  },
  builder: {
    kind: "builder",
    motif: "blueprint-spark",
    primary: "#2B3E63",
    accent: "#DF6131",
    surface: "#ECEFF7",
    border: "#C2CCE2",
    stripe: "#2B3E63",
    altDescription: "Modular curriculum blueprint blocks with a four-point spark",
  },
  branding: {
    kind: "branding",
    motif: "university-shield",
    primary: "#A83E1B",
    accent: "#D49635",
    surface: "#FAF0E9",
    border: "#E6C7B4",
    stripe: "#A83E1B",
    altDescription: "Quartered university crest shield showing custom colours and banner",
  },
};

export function getPassVisualTheme(kind: AnyPassKind): PassVisualTheme {
  return PASS_VISUAL_THEMES[kind];
}
