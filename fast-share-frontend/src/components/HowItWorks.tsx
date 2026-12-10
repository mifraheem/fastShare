/**
 * Three looping vector illustrations (inline SVG + CSS keyframes in index.css).
 * Colors come from currentColor and the theme tokens, so they follow light/dark mode.
 * prefers-reduced-motion stops them (global rule in index.css).
 */

const tile = "fill-background stroke-border";

function CreateArt() {
  const chars = ["T", "9", "Q", "B", "M", "B"];
  return (
    <svg viewBox="0 0 200 120" className="h-full w-full" aria-hidden>
      <rect x="20" y="22" width="160" height="76" rx="12" className="fill-card stroke-border" />
      {chars.map((c, i) => (
        <g key={i} transform={`translate(${34 + i * 23} 44)`}>
          <rect width="19" height="26" rx="5" className={tile} />
          <text
            x="9.5"
            y="18.5"
            textAnchor="middle"
            className="hiw-char fill-foreground font-mono text-[13px] font-semibold"
            style={{ animationDelay: `${0.25 + i * 0.22}s` }}
          >
            {c}
          </text>
        </g>
      ))}
      <rect x="34" y="78" width="132" height="8" rx="4" className="hiw-button fill-primary" />
    </svg>
  );
}

function ShareArt() {
  return (
    <svg viewBox="0 0 200 120" className="h-full w-full" aria-hidden>
      {/* laptop */}
      <rect x="14" y="26" width="72" height="50" rx="6" className="fill-card stroke-border" />
      <rect x="6" y="78" width="88" height="6" rx="3" className="fill-border" />
      {/* phone */}
      <rect x="136" y="20" width="44" height="76" rx="9" className="fill-card stroke-border" />
      <rect x="152" y="25" width="12" height="3" rx="1.5" className="fill-border" />
      {/* path */}
      <path d="M90 52 C 110 30, 120 30, 134 48" className="hiw-path fill-none stroke-primary/40" strokeWidth="1.5" strokeDasharray="3 4" />
      {/* message bubble travelling */}
      <g className="hiw-fly">
        <rect x="24" y="36" width="34" height="14" rx="7" className="fill-primary" />
        <rect x="30" y="41.5" width="20" height="3" rx="1.5" className="fill-primary-foreground/80" />
      </g>
      {/* file travelling, a beat later */}
      <g className="hiw-fly hiw-fly-late">
        <path d="M28 54 h12 l6 6 v14 h-18 z" className="fill-background stroke-foreground/50" />
        <path d="M40 54 v6 h6" className="fill-none stroke-foreground/50" />
      </g>
      {/* arrived items on the phone */}
      <rect x="143" y="36" width="30" height="10" rx="5" className="hiw-arrive fill-primary" />
      <rect x="143" y="52" width="22" height="16" rx="3" className="hiw-arrive hiw-arrive-late fill-background stroke-foreground/40" />
    </svg>
  );
}

function CloseArt() {
  // circumference of r=34 ≈ 213.6
  return (
    <svg viewBox="0 0 200 120" className="h-full w-full" aria-hidden>
      <circle cx="100" cy="60" r="34" className="fill-none stroke-border" strokeWidth="5" />
      <circle
        cx="100"
        cy="60"
        r="34"
        className="hiw-drain fill-none stroke-foreground"
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray="213.6"
        transform="rotate(-90 100 60)"
      />
      <g className="hiw-vanish">
        <rect x="84" y="48" width="32" height="5" rx="2.5" className="fill-muted-foreground/60" />
        <rect x="84" y="57.5" width="24" height="5" rx="2.5" className="fill-muted-foreground/60" />
        <rect x="84" y="67" width="28" height="5" rx="2.5" className="fill-muted-foreground/60" />
      </g>
      <path d="M92 60 l6 6 l11 -12" className="hiw-done fill-none stroke-success" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const STEPS = [
  { Art: CreateArt, title: "Drop your files", body: "You get a 6-character code right away. No account, no email." },
  { Art: ShareArt, title: "They enter the code", body: "On any phone or laptop. Files, chat and screenshots arrive live." },
  { Art: CloseArt, title: "It closes itself", body: "When time runs out, every message and file is deleted for good." },
];

export function HowItWorks() {
  return (
    <section className="border-t pt-10 [contain-intrinsic-size:auto_420px] [content-visibility:auto]" aria-labelledby="how-it-works">
      <h2 id="how-it-works" className="text-lg font-semibold tracking-tight">
        How it works
      </h2>
      <ol className="mt-5 grid gap-3 sm:grid-cols-3 sm:gap-4">
        {STEPS.map(({ Art, title, body }, i) => (
          <li key={title} className="flex items-center gap-4 rounded-xl border bg-card p-3 sm:block sm:p-4">
            <div className="aspect-[5/3] w-28 shrink-0 overflow-hidden rounded-lg bg-background/60 text-foreground sm:w-auto">
              <Art />
            </div>
            <div className="min-w-0">
            <p className="text-sm font-medium sm:mt-4">
              <span className="mr-2 font-mono text-xs text-muted-foreground">{i + 1}</span>
              {title}
            </p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Small animated mark: a ring that drains and refills, like a room's lifetime. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <circle cx="12" cy="12" r="9" className="fill-none stroke-border" strokeWidth="2.5" />
      <circle
        cx="12"
        cy="12"
        r="9"
        className="logo-drain fill-none stroke-primary"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray="56.55"
        transform="rotate(-90 12 12)"
      />
      <circle cx="12" cy="12" r="2.5" className="fill-foreground" />
    </svg>
  );
}

/** Time-left ring for a room row: full when created, empty at close. */
export function TimeRing({ fraction, low }: { fraction: number; low?: boolean }) {
  const c = 2 * Math.PI * 8;
  return (
    <svg viewBox="0 0 20 20" className="size-5 shrink-0" aria-hidden>
      <circle cx="10" cy="10" r="8" className="fill-none stroke-border" strokeWidth="2.5" />
      <circle
        cx="10"
        cy="10"
        r="8"
        className={low ? "fill-none stroke-warning" : "fill-none stroke-foreground/70"}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0, Math.min(1, fraction)))}
        transform="rotate(-90 10 10)"
        style={{ transition: "stroke-dashoffset 1s linear" }}
      />
    </svg>
  );
}

/** Empty "Your rooms": a door that gently opens and closes. */
export function EmptyRoomsArt() {
  return (
    <svg viewBox="0 0 64 48" className="h-12 w-16 shrink-0 text-muted-foreground" aria-hidden>
      <rect x="18" y="6" width="28" height="38" rx="3" className="fill-none stroke-current" strokeWidth="1.5" />
      <g className="empty-door">
        <rect x="18" y="6" width="28" height="38" rx="3" className="fill-card stroke-current" strokeWidth="1.5" />
        <circle cx="40" cy="26" r="1.6" className="fill-current" />
      </g>
      <path d="M6 44 h52" className="stroke-current" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
