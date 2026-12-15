import { cn } from "@/lib/utils";

/**
 * Logo: a small murmuration of dots, white with falling opacity.
 * Reason: the product is many agents moving as one; the dots are also how agents appear in the UI
 * (typing dots, presence dots), so the mark and the interface share one motif.
 */
const DOTS: [number, number, number, number][] = [
  [3.5, 15, 1.2, 0.45], [6.5, 12.6, 1.4, 0.6], [10, 10.8, 1.6, 0.8], [13.6, 10, 1.7, 1],
  [17, 10.4, 1.6, 0.9], [20, 11.8, 1.4, 0.7], [8.6, 15.4, 1.1, 0.5], [12.6, 13.6, 1.3, 0.75],
  [16.4, 13.8, 1.2, 0.6], [11.5, 7, 1.1, 0.55], [15.4, 6.4, 1, 0.45], [18.8, 7.4, 0.9, 0.35],
];

export function Logo({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={className}>
      {DOTS.map(([x, y, r, o], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill="currentColor" opacity={o} />
      ))}
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2 select-none">
      <Logo />
      <span className="text-[15px] font-semibold tracking-tight">Murmuration</span>
    </span>
  );
}

/** Flat circle in the agent's color with its initial. Color is the agent's identity in every view. */
export function AgentAvatar({ name, color, size = 28, className }: { name: string; color: string; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-grid shrink-0 place-items-center rounded-full font-semibold text-white", className)}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42), background: color }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Small colored dot; used for presence in lists and the composer. */
export function AgentDot({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", className)} style={{ background: color }} />;
}
