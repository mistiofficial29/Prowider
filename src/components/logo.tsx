/** One enquiry on the left, three providers on the right. */
export function Logo() {
  return (
    <span className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="#2563EB" />
        <path
          d="M9 16h14M9 16c6 0 7-8 14-8M9 16c6 0 7 8 14 8"
          stroke="#fff"
          strokeWidth="2.4"
          strokeLinecap="round"
          fill="none"
        />
        <circle cx="8.5" cy="16" r="3" fill="#fff" />
      </svg>
      Prowider
    </span>
  );
}
