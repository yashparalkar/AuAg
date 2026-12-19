/** The AuAg mark: gold, silver and black quarters. */
export default function Mark({ className = 'h-7 w-7' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <clipPath id="mark">
          <rect width="32" height="32" rx="6" />
        </clipPath>
        <linearGradient id="mark-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c7922b" />
          <stop offset=".55" stopColor="#f0cb66" />
          <stop offset="1" stopColor="#d3a138" />
        </linearGradient>
        <linearGradient id="mark-silver" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#eef0f1" />
          <stop offset="1" stopColor="#aab0b4" />
        </linearGradient>
      </defs>
      <g clipPath="url(#mark)">
        <rect width="32" height="32" fill="#16171a" />
        <rect width="16" height="16" fill="url(#mark-gold)" />
        <rect x="16" y="16" width="16" height="16" fill="url(#mark-silver)" />
      </g>
      <rect x=".5" y=".5" width="31" height="31" rx="5.5" fill="none" stroke="#8a9095" strokeOpacity=".35" />
    </svg>
  );
}
