/** The Hyperfluid mark ("Flow H"), as in public/brand/mark.svg; drawn inline so it needs no landing styles. */
export function Mark({ size = 36, title }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" fill="none" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <rect x="6" y="6" width="84" height="84" rx="24" fill="#FBE74E" stroke="#0F0F0F" strokeWidth="5" />
      <rect x="22" y="22" width="14" height="52" rx="7" fill="#0F0F0F" />
      <rect x="60" y="22" width="14" height="52" rx="7" fill="#0F0F0F" />
      <path d="M30 50 C 40 38, 52 62, 66 46" stroke="#2A5CD3" strokeWidth="10" strokeLinecap="round" />
    </svg>
  );
}
