import { getPassVisualTheme } from "@/lib/passVisuals";
import type { AnyPassKind } from "@/lib/types";

export type PassEmblemSize = "xs" | "sm" | "md" | "lg";

const SIZE_PX: Record<PassEmblemSize, number> = {
  xs: 20,
  sm: 26,
  md: 42,
  lg: 56,
};

interface PassEmblemProps {
  kind: AnyPassKind;
  size?: PassEmblemSize;
  /** Provide an accessible label only when the emblem stands alone without adjacent text. */
  label?: string;
  className?: string;
}

/**
 * Handcrafted geometric SVG emblems for each of the 5 You Teach You passes.
 * Designed in the same warm-ivory editorial printmaking style as public/book.svg
 * so every pass has both a distinct silhouette and a distinct harmonious colour palette.
 */
export function PassEmblem({
  kind,
  size = "md",
  label,
  className = "",
}: PassEmblemProps) {
  const theme = getPassVisualTheme(kind);
  const px = SIZE_PX[size];
  const decorative = !label;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={px}
      height={px}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-label={label}
      className={`shrink-0 ${className}`.trim()}
    >
      {/* Framed warm-paper badge tile */}
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="15"
        fill={theme.surface}
        stroke={theme.border}
        strokeWidth="2.5"
      />

      {kind === "publishing" && (
        <g>
          {/* Radiating beacon rays */}
          <path
            d="M32 9.5v4.5M20.5 14l2.8 3.2M43.5 14l-2.8 3.2"
            stroke={theme.accent}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          {/* Rising sun */}
          <circle cx="32" cy="25" r="8.5" fill={theme.accent} />
          {/* Open book echoing public/book.svg */}
          <path
            d="M11 28L32 37.5L53 28V48L32 55.5L11 48Z"
            fill={theme.primary}
            stroke="#FAF9F4"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M32 37.5V55.5M11 37.5L32 46.5L53 37.5"
            fill="none"
            stroke="#FAF9F4"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </g>
      )}

      {kind === "voice" && (
        <g>
          {/* Studio voice capsule */}
          <rect
            x="16"
            y="14"
            width="15"
            height="24"
            rx="7.5"
            fill={theme.primary}
          />
          {/* Capsule grille slots */}
          <path
            d="M20.5 21.5h6M20.5 26.5h6"
            stroke="#FAF9F4"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          {/* Yoke & stand */}
          <path
            d="M11.5 27.5c0 7 5.4 12.5 12 12.5s12-5.5 12-12.5M23.5 40v9M17 49h13"
            fill="none"
            stroke={theme.primary}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Harmonic sound waves */}
          <path
            d="M39.5 21c3.3 3.2 3.3 9.8 0 13"
            fill="none"
            stroke={theme.accent}
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M45.5 16c5.8 5.8 5.8 17.2 0 23"
            fill="none"
            stroke={theme.accent}
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="46.5" cy="46" r="3" fill={theme.accent} />
        </g>
      )}

      {kind === "certificates" && (
        <g>
          {/* Notched diploma ribbons */}
          <path
            d="M22 36l-4 17 7-3.8 5 4.2 2-15.4"
            fill={theme.primary}
            stroke="#FAF9F4"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M42 36l4 17-7-3.8-5 4.2-2-15.4"
            fill={theme.primary}
            stroke="#FAF9F4"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          {/* Scalloped gold wax seal medallion */}
          <path
            d="M32 10.5l3.6 2.9 4.6-.5 1.9 4.2 4.3 1.7-.4 4.6 3 3.6-3 3.6.4 4.6-4.3 1.7-1.9 4.2-4.6-.5-3.6 2.9-3.6-2.9-4.6.5-1.9-4.2-4.3-1.7.4-4.6-3-3.6 3-3.6-.4-4.6 4.3-1.7 1.9-4.2 4.6.5z"
            fill={theme.accent}
            stroke="#FAF9F4"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          {/* Inner burgundy seal */}
          <circle
            cx="32"
            cy="27"
            r="10.5"
            fill={theme.primary}
            stroke="#FAF9F4"
            strokeWidth="1.8"
          />
          {/* Crisp verification checkmark */}
          <path
            d="M27 27.2l3.4 3.4 6.8-7"
            fill="none"
            stroke="#FAF9F4"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}

      {kind === "builder" && (
        <g>
          {/* Modular curriculum blueprint blocks */}
          <rect
            x="12"
            y="36"
            width="17"
            height="14"
            rx="3.5"
            fill={theme.primary}
            stroke="#FAF9F4"
            strokeWidth="1.8"
          />
          <rect
            x="29"
            y="36"
            width="17"
            height="14"
            rx="3.5"
            fill={theme.primary}
            stroke="#FAF9F4"
            strokeWidth="1.8"
          />
          <rect
            x="18"
            y="22"
            width="17"
            height="14"
            rx="3.5"
            fill="#3D5582"
            stroke="#FAF9F4"
            strokeWidth="1.8"
          />
          {/* Subtle page lines inside blocks */}
          <path
            d="M16.5 43h8M33.5 43h8M22.5 29h8"
            stroke="#FAF9F4"
            strokeWidth="2"
            strokeLinecap="round"
          />
          {/* Four-point Prompt-to-Build spark */}
          <path
            d="M46 10.5l2.2 6.8 6.8 2.2-6.8 2.2-2.2 6.8-2.2-6.8-6.8-2.2 6.8-2.2z"
            fill={theme.accent}
            stroke="#FAF9F4"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <circle cx="35.5" cy="14" r="2.3" fill="#D9932B" />
        </g>
      )}

      {kind === "branding" && (
        <g>
          {/* Top heraldic crown / banner bar */}
          <path
            d="M22 14.5l4.5-4 5.5 3.5 5.5-3.5 4.5 4"
            fill="none"
            stroke="#D49635"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Top-left: Forest green */}
          <path d="M15 18H32V34H15Z" fill="#174B41" />
          {/* Top-right: Warm gold */}
          <path d="M32 18H49V34H32Z" fill="#D49635" />
          {/* Bottom-left: Warm ivory paper */}
          <path d="M15 34H32V54C22.4 51.1 15 44 15 34Z" fill="#FAF9F4" />
          {/* Bottom-right: Burnt sienna */}
          <path
            d="M32 34H49C49 44 41.6 51.1 32 54Z"
            fill={theme.primary}
          />
          {/* Crisp heraldic cross divider */}
          <path d="M32 18V54M15 34H49" stroke="#FAF9F4" strokeWidth="2" />
          {/* Shield outer frame */}
          <path
            d="M15 18H49V34C49 44 41.6 51.1 32 54C22.4 51.1 15 44 15 34Z"
            fill="none"
            stroke="#172F31"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
        </g>
      )}
    </svg>
  );
}
