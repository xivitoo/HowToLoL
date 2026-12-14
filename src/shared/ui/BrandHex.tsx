// HowToLoL Hextech hexagon emblem displaying HTL in gold/teal.
export function BrandHex({ size = 22 }: { size?: number }) {
  return (
    <svg
      className="brand-hex-svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="htlGold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#f0e6d2" />
          <stop offset="50%" stopColor="#c8aa6e" />
          <stop offset="100%" stopColor="#785a28" />
        </linearGradient>
        <linearGradient id="htlTeal" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0ac8b9" />
          <stop offset="100%" stopColor="#0397ab" />
        </linearGradient>
      </defs>
      <polygon points="32,2 58,17 58,47 32,62 6,47 6,17" fill="#010a13" stroke="url(#htlGold)" strokeWidth="4" />
      <polygon points="32,9 51,20 51,44 32,55 13,44 13,20" fill="#091428" stroke="url(#htlTeal)" strokeWidth="2" />
      <text
        x="32"
        y="37.5"
        textAnchor="middle"
        fontFamily="Segoe UI, Segoe UI Variable, system-ui, sans-serif"
        fontWeight="800"
        fontSize="16"
        letterSpacing="0.5"
        fill="#f0e6d2"
      >
        HTL
      </text>
    </svg>
  );
}
