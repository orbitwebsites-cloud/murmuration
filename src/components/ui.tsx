"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

/** Brand mark: a small flock of starlings sweeping in one curve. */
export function Logo({ size = 22 }: { size?: number }) {
  const dots: [number, number, number][] = [
    [3, 15, 1.3], [6, 12.5, 1.5], [9.5, 10.5, 1.7], [13, 9.5, 1.8], [16.5, 9.8, 1.7],
    [19.5, 11.2, 1.5], [21.5, 13.5, 1.2], [8, 15.5, 1.1], [12, 13.4, 1.3], [16, 13.2, 1.2],
    [11, 6.8, 1.1], [15, 6, 1], [18.5, 6.8, 0.9],
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <defs>
        <linearGradient id="m-ember" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-2)" />
        </linearGradient>
      </defs>
      {dots.map(([x, y, r], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill="url(#m-ember)" />
      ))}
    </svg>
  );
}

export function Wordmark() {
  return (
    <div className="flex items-center gap-2 select-none">
      <Logo />
      <span className="text-[17px] font-semibold tracking-tight">Murmuration</span>
    </div>
  );
}

/** Colored circle with the agent's initial. */
export function AgentAvatar({ name, color, size = 28 }: { name: string; color: string; size?: number }) {
  return (
    <div
      className="grid shrink-0 place-items-center rounded-full font-semibold text-white ring-2 ring-panel"
      style={{ width: size, height: size, fontSize: size * 0.42, background: `linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 65%, black))` }}
    >
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
}

export function IconButton({
  label, onClick, children, active, className = "",
}: { label: string; onClick?: () => void; children: ReactNode; active?: boolean; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`grid size-8 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-fg ${active ? "bg-surface-2 text-fg" : ""} ${className}`}
    >
      {children}
    </button>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label={title}
        className={`rise w-full ${wide ? "max-w-3xl" : "max-w-md"} max-h-[85vh] overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="font-semibold">{title}</h2>
          <IconButton label="Close" onClick={onClose}><X size={16} /></IconButton>
        </div>
        <div className="max-h-[calc(85vh-56px)] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export const inputCls =
  "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg outline-none transition placeholder:text-faint focus:border-line-strong focus:ring-2 focus:ring-[var(--glow)]";
