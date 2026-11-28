import type { ThemeStyleId } from "./themeCatalog";

type IconProps = {
  styleId: ThemeStyleId;
  size?: number;
  className?: string;
};

/** Top-left / brand mark icons — one silhouette per theme style. */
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
    case "inkwash":
      return (
        <svg {...common}>
          <rect width="32" height="32" rx="7" fill="#2a2a28" />
          <path
            d="M9 24c5.5-6.5 9.5-12.5 13.5-18-.3 4-2 9.5-7 15.2z"
            fill="#f3f1ec"
            opacity="0.92"
          />
          <circle cx="22.5" cy="8" r="2.2" fill="#f3f1ec" opacity="0.75" />
        </svg>
      );
    case "tech":
      return (
        <svg {...common}>
          <rect width="32" height="32" rx="7" fill="#0f1a2a" />
          <path
            d="M16 6l8 4.5v11L16 26l-8-4.5v-11z"
            fill="none"
            stroke="#5eb0ff"
            strokeWidth="1.6"
          />
          <circle cx="16" cy="16" r="3.2" fill="#5eb0ff" />
          <path
            d="M16 9.2v3.2M16 19.6v3.2M9.2 16h3.2M19.6 16h3.2"
            stroke="#8ec5ff"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>
      );
    case "xuan":
      return (
        <svg {...common}>
          <rect width="32" height="32" rx="7" fill="#8a6a3e" />
          <rect
            x="8"
            y="7"
            width="16"
            height="18"
            rx="2"
            fill="#f7f0e4"
            opacity="0.95"
          />
          <path
            d="M12 12h8M12 16h8M12 20h5"
            stroke="#8a6a3e"
            strokeWidth="1.4"
            strokeLinecap="round"
            opacity="0.7"
          />
          <circle cx="21" cy="21" r="3" fill="#c49a2a" opacity="0.85" />
        </svg>
      );
    case "aurora":
      return (
        <svg {...common}>
          <defs>
            <linearGradient id="ag" x1="0" y1="0" x2="1" y2="1">
              <stop stopColor="#4fd1c5" />
              <stop offset="1" stopColor="#8e7dff" />
            </linearGradient>
          </defs>
          <rect width="32" height="32" rx="7" fill="#12182a" />
          <path
            d="M5 20c4-7 9-11 14-12 2 4 3 8 2 13-5 1-11 2-16-1z"
            fill="url(#ag)"
            opacity="0.9"
          />
          <circle cx="22" cy="10" r="2.4" fill="#e8f7ff" />
          <circle cx="12" cy="9" r="1.2" fill="#b388ff" opacity="0.9" />
        </svg>
      );
    case "kiln":
      return (
        <svg {...common}>
          <rect width="32" height="32" rx="7" fill="#2a1c16" />
          <path
            d="M16 5c4.5 5.5 8 9 8 14a8 8 0 1 1-16 0c0-5 3.5-8.5 8-14z"
            fill="#e07a5f"
          />
          <path
            d="M16 12c2.4 3 3.6 5 3.6 7.2a3.6 3.6 0 1 1-7.2 0c0-2.2 1.2-4.2 3.6-7.2z"
            fill="#f0c08a"
          />
        </svg>
      );
    case "qingzhi":
    default:
      return (
        <svg {...common}>
          <rect width="32" height="32" rx="7" fill="#1a7a62" />
          <path
            d="M10 22c5-1 9-5 11-11-4 1-8 3-11 7z"
            fill="#d8f3e8"
            opacity="0.95"
          />
          <path
            d="M12 14c3-4 7-6 11-7-1 4-3 8-7 11"
            fill="none"
            stroke="#9fd9bf"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <circle cx="12.5" cy="21.5" r="2" fill="#7dcea8" />
        </svg>
      );
  }
}
