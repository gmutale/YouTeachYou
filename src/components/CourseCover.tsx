const palettes = [
  ["#475777", "#c1dbef"],
  ["#ebba83", "#894423"],
  ["#893e2d", "#ffdca9"],
  ["#225451", "#bfdbb8"],
];

export function CourseCover({ id }: { id: string }) {
  const seed = [...id].reduce(
    (total, letter) => (31 * total + letter.charCodeAt(0)) >>> 0,
    0,
  );
  const variant = seed % palettes.length;
  const offset = (seed >>> 3) % 18;
  const [background, ink] = palettes[variant];
  return (
    <svg
      className="cover"
      aria-hidden="true"
      viewBox="0 0 116 108"
      preserveAspectRatio="xMidYMid slice"
      style={{ background }}
      stroke={ink}
      fill="none"
    >
      {Array.from({ length: 30 }, (_, j) =>
        variant === 1 || variant === 2 ? (
          <ellipse
            key={j}
            cx="58"
            cy="54"
            rx="47"
            ry={16 + offset}
            transform={`rotate(${6 * j} 58 54)`}
          />
        ) : (
          <path
            key={j}
            d={`M-5 ${10 + j * 4} Q35 ${125 + offset - j * 4} 60 54 T121 ${100 - j * 4}`}
          />
        ),
      )}
    </svg>
  );
}
