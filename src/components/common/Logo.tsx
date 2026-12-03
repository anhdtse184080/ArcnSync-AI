import { Link } from 'react-router-dom';

export interface LogoProps {
  size?: number;
  showText?: boolean;
  className?: string;
  /** When set, the logo becomes an SPA link to this route. Omit for static logos (e.g. Footer). */
  to?: string;
  /** 'onDark': for dark backgrounds (the footer), use a light wordmark. */
  tone?: 'default' | 'onDark';
}

export const Logo: React.FC<LogoProps> = ({
  size = 36,
  showText = true,
  className = '',
  to,
  tone = 'default',
}: LogoProps) => {
  const onDark = tone === 'onDark';
  const ink = onDark ? '#FBF8EF' : '#292824';
  const cutout = onDark ? '#2B2418' : '#FBF8EF';
  const structureInk = onDark ? '#FBF8EF' : '#2B2B2B';
  const mark = (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg
        width={size}
        height={size * 0.925}
        viewBox="0 0 320 286"
        preserveAspectRatio="none"
        fill="none"
        aria-hidden="true"
      >
        {/* Frame: rounded top-left, wide left post (down to the bottom with a rounded corner), thick top bar, right post. */}
        <path d="M0.0 267.6L0.0 30.7C0.0 10.7 12.0 0.0 32.7 0.0L320.0 0.0L320.0 267.0L294.2 267.0L294.2 37.4L72.3 37.4L72.3 254.3L41.3 254.3L31.0 286.0L20.6 286.0C8.6 286.0 0.0 277.7 0.0 267.6Z" fill={structureInk} />

        {/* Cream chair cushion cut out of the black post (slanted left edge). */}
        <path d="M13.8 155.8C13.8 147.5 25.8 145.8 41.3 146.8C58.5 147.5 65.4 154.2 68.8 164.2L82.6 204.2C85.0 211.6 87.7 213.6 95.3 213.6L125.6 213.6C146.2 213.6 161.7 220.9 163.4 239.3L163.4 286.0L31.0 286.0L41.3 254.3Z" fill={cutout} />

        {/* Black chair back + thin armrest band ending in a straight front leg. */}
        <path d="M72.3 145.8L94.6 145.8C113.5 145.8 125.6 157.5 126.3 177.5L127.7 207.6L129.0 207.6C156.6 207.6 170.3 220.9 170.3 244.3L170.3 286.0L161.7 286.0L161.7 237.6C161.7 224.3 149.7 213.6 129.0 213.6L95.3 213.6C87.7 213.6 85.0 211.6 82.6 204.2L68.8 164.2C67.1 157.5 70.5 150.8 72.3 146.8Z" fill={structureInk} />

        {/* Black seat base block with slanted left end. */}
        <path d="M56.8 254.3L143.5 254.3C148.3 254.3 151.4 257.0 151.4 261.6L151.4 286.0L41.3 286.0Z" fill={structureInk} />

        {/* Pendant light. */}
        <path d="M205 38V79" stroke={ink} strokeWidth="7" />
        <path d="M152 125A53 47 0 0 1 258 125H152Z" fill="#B96842" />

        {/* Centered pedestal table, kept clear of the sofa arm. */}
        <ellipse cx="212" cy="203" rx="59" ry="12" fill={ink} />
        <path d="M207 211H217V263C217 270 224 273 239 276C247 278 246 285 237 286H187C178 286 177 278 185 276C200 273 207 270 207 263V211Z" fill={ink} />
      </svg>

      {/* Brand name */}
      {showText && (
        <span
          className={`font-medium ${onDark ? 'text-white' : 'text-slate-900'} tracking-tight select-none`}
          style={{
            fontSize: `${size * 0.53}px`,
          }}
        >
          <span className="font-normal">Arcn</span><span className="font-bold">Sync</span><span className="font-normal"> AI</span>
        </span>
      )}
    </div>
  );

  if (!to) return mark;

  return (
    <Link
      to={to}
      aria-label="ArcnSync AI home"
      className="inline-flex shrink-0 cursor-pointer rounded-lg transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      {mark}
    </Link>
  );
};
