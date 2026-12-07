import type { ThemeStyleId } from "./themeCatalog";

type IconProps = {
  styleId: ThemeStyleId;
  size?: number;
  className?: string;
};

/** Official 青枝 product mark (desktop / window / splash). */
export function QingzhiBrandMark({
  size = 72,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <img
      src="/brand/qingzhi-icon.png"
      alt=""
      width={size}
      height={size}
      draggable={false}
      className={className ?? "qingzhi-brand-mark"}
      aria-hidden
    />
  );
}

/** Brand mark: 青枝 Git branch silhouette in each theme's material language. */
export function ThemeBrandIcon({
  styleId,
  size = 16,
  className,
}: IconProps) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 32 32",
    className: className ?? "theme-brand-icon",
    "aria-hidden": true as const,
  };

  switch (styleId) {
    case "tech":
      // Holographic cyan branch + soft data glow
      return (
        <svg {...common}>
          <defs>
            <filter id="tech-glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="1.2" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <rect width="32" height="32" rx="6" fill="#0a1420" />
          <circle cx="16" cy="16" r="11" fill="none" stroke="#5ec8f0" strokeWidth="0.5" opacity="0.25" />
          <g filter="url(#tech-glow)" fill="none" stroke="#5ec8f0" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="16" cy="24.5" r="2" />
            <path d="M16 22.5V12.5" />
            <path d="M16 16c-3.2-1.6-5.8-1.5-7.6.2" />
            <path d="M16 14.5c3-1.8 5.8-1.6 7.6.1" />
            <circle cx="8.2" cy="16.4" r="1.5" />
            <circle cx="23.8" cy="15" r="1.5" />
            <path d="M16 12.5c-1.6-2.4-1.2-4.8.2-6.2" />
            <circle cx="17" cy="6.2" r="1.45" />
          </g>
          <circle cx="16" cy="16" r="1" fill="#9fe0ff" opacity="0.9" />
        </svg>
      );
    case "inkwash":
      // Ink-wash expressive branch + vermilion seal
      return (
        <svg {...common}>
          <rect width="32" height="32" rx="4" fill="#f4f1ea" />
          <path
            d="M15.2 25.5c.3-4.5.2-9.2-.6-13.5 1.4 3.2 2.2 7.4 2.1 11.8"
            fill="#2f3834"
            opacity="0.88"
          />
          <path
            d="M14.6 16.2c-3.4-1.8-5.8-1.2-7.2.6M17 14.8c3.2-2 6-1.6 7.4.4M16.4 11c-1.2-2.6-.4-5 1.4-6.4"
            fill="none"
            stroke="#3d5248"
            strokeWidth="1.35"
            strokeLinecap="round"
            opacity="0.78"
          />
          <path d="M7.2 15.6c1.8-2.6 3.6-3 5-.8-1.6 1.2-3 2-5 .8z" fill="#6a8f7e" opacity="0.55" />
          <path d="M20.2 13.4c1.6-2.4 3.6-2.8 4.8-.8-1.5 1-2.8 1.8-4.8.8z" fill="#7a9a8a" opacity="0.5" />
          <path d="M16.8 8.2c.8-1.8 2-2.4 3.1-1.2-1 .7-1.8 1.3-3.1 1.2z" fill="#8aab9a" opacity="0.48" />
          <rect x="12.8" y="24.6" width="6.4" height="3.6" rx="0.5" fill="#b5453a" />
          <path d="M14.2 25.7h3.6M14.8 26.8h2.4" stroke="#f4f1ea" strokeWidth="0.65" opacity="0.9" />
        </svg>
      );
    case "cyberpunk":
      // Metallic branch + cyan/magenta neon outline
      return (
        <svg {...common}>
          <defs>
            <linearGradient id="cy-metal" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#c8d4e0" />
              <stop offset="1" stopColor="#6a7380" />
            </linearGradient>
          </defs>
          <rect width="32" height="32" rx="4" fill="#0b0b14" />
          <g fill="none" stroke="#2de2ff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="16" cy="24.4" r="2.05" />
            <path d="M16 22.3V12.2" />
            <path d="M16 15.8c-3.3-1.5-6-.9-7.5.8" />
            <path d="M16 14.2c3.1-1.7 6-1.2 7.5.7" />
            <circle cx="8.3" cy="16.8" r="1.55" />
            <circle cx="23.7" cy="15.1" r="1.55" />
            <path d="M16 12.2c-1.5-2.5-1-5 .4-6.3" />
            <circle cx="17.1" cy="5.8" r="1.5" />
          </g>
          <g fill="none" stroke="#ff3d9a" strokeWidth="0.7" opacity="0.7" strokeLinecap="round">
            <path d="M16.7 22.3V12.2" />
            <path d="M16.7 14.2c3.1-1.7 6-1.2 7.5.7" />
          </g>
          <circle cx="16" cy="15.5" r="1.15" fill="url(#cy-metal)" />
        </svg>
      );
    case "skeuo":
      // Provided soft crystal-branch artwork — use the image as-is.
      return (
        <img
          src="/theme-icons/skeuo.png"
          width={size}
          height={size}
          alt=""
          aria-hidden
          draggable={false}
          className={className ?? "theme-brand-icon"}
        />
      );
    case "fantasy":
      // Provided crystal-tree artwork — use the image as-is.
      return (
        <img
          src="/theme-icons/fantasy.png"
          width={size}
          height={size}
          alt=""
          aria-hidden
          draggable={false}
          className={className ?? "theme-brand-icon"}
        />
      );
    case "custom":
      return (
        <svg {...common}>
          <rect width="32" height="32" rx="7" fill="#4a5560" />
          <g fill="none" stroke="#e8eef4" strokeWidth="1.5" strokeLinecap="round">
            <circle cx="16" cy="24" r="2" />
            <path d="M16 22V13" />
            <path d="M16 16c-3-1.4-5.5-.8-7 .8" />
            <path d="M16 14.5c2.8-1.6 5.5-1.1 7 .7" />
            <circle cx="8.8" cy="17" r="1.4" />
            <circle cx="23.2" cy="15.4" r="1.4" />
            <path d="M16 13c-1.3-2.2-.8-4.4.5-5.6" />
            <circle cx="17" cy="7.2" r="1.35" />
          </g>
        </svg>
      );
    case "qingzhi":
    default:
      return (
        <svg {...common}>
          <rect width="32" height="32" rx="7" fill="#1a7a62" />
          <g fill="none" stroke="#e8f6f1" strokeWidth="1.55" strokeLinecap="round">
            <circle cx="16" cy="24" r="2.05" />
            <path d="M16 22V13" />
            <path d="M16 16c-3.1-1.4-5.6-.8-7.1.8" />
            <path d="M16 14.5c2.9-1.6 5.6-1.1 7.1.7" />
            <circle cx="8.7" cy="17" r="1.45" />
            <circle cx="23.3" cy="15.4" r="1.45" />
            <path d="M16 13c-1.4-2.2-.9-4.4.5-5.6" />
            <circle cx="17" cy="7.2" r="1.4" />
          </g>
        </svg>
      );
  }
}
