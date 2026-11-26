export function PennaMark({ size = 40, plain = false }: { size?: number; plain?: boolean }) {
  if (plain) {
    return (
      <svg width={size} height={size} viewBox="0 0 96 96" fill="none" aria-hidden="true">
        <path d="M30 10h32l16 16v60a4 4 0 0 1-4 4H30a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4z" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
        <path d="M62 10v16h16" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
        <path d="M38 40h28M40 51h22M42 62h16" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        <path d="M24 80l2-9 17-17a4 4 0 0 1 5.6 0l2.4 2.4a4 4 0 0 1 0 5.6L32 78.6z" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="penna-mark-bg" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#5473e4" />
          <stop offset="1" stopColor="#2f4bc0" />
        </linearGradient>
      </defs>
      <rect width="96" height="96" rx="24" fill="url(#penna-mark-bg)" />
      <rect x="0.75" y="0.75" width="94.5" height="94.5" rx="23.25" stroke="white" strokeOpacity="0.16" />
      <path d="M36 18h26l12 12v42a4 4 0 0 1-4 4H36a4 4 0 0 1-4-4V22a4 4 0 0 1 4-4z" stroke="white" strokeWidth="2.8" strokeLinejoin="round" />
      <path d="M62 18v12h12" stroke="white" strokeWidth="2.8" strokeLinejoin="round" />
      <path d="M42 40h24M44 49h20M46 58h14" stroke="white" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M30 76l1.6-7 12.8-12.8a3 3 0 0 1 4.2 0l1.4 1.4a3 3 0 0 1 0 4.2L36 74.4z" stroke="white" strokeWidth="2.8" strokeLinejoin="round" />
    </svg>
  );
}
