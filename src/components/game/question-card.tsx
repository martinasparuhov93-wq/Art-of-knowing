import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Mark } from "./brand";

function Face({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "card-face flex flex-col overflow-hidden rounded-[0.9rem] shadow-card",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** One card design for the whole deck: no categories, colours or levels. */
export function QuestionCard({
  faceUp,
  children,
  className,
}: {
  faceUp: boolean;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("card-3d aspect-[5/7] w-[min(74vw,19rem)]", className)}>
      <div className="card-inner h-full w-full" data-face-up={faceUp}>
        <Face className="bg-burgundy text-ivory">
          <div className="m-3 flex flex-1 flex-col items-center justify-center gap-5 rounded-[0.55rem] border border-ivory/35">
            <Mark className="h-8 text-ivory" />
            <p className="eyebrow text-ivory/80">The Art of Knowing</p>
          </div>
        </Face>
        <Face className="card-face-front bg-paper text-ink">
          <div className="m-3 flex flex-1 flex-col rounded-[0.55rem] border border-ink/15 px-5 py-5">
            <div className="flex items-center justify-between text-ink/55">
              <Mark className="h-3.5" />
              <span className="eyebrow">Predict first</span>
            </div>
            <div className="flex flex-1 items-center">{children}</div>
            <div className="h-px w-10 bg-burgundy/60" />
          </div>
        </Face>
      </div>
    </div>
  );
}

export function QuestionText({ children }: { children: ReactNode }) {
  return (
    <p className="font-serif text-[1.45rem] leading-[1.25] text-balance sm:text-[1.6rem]">
      {children}
    </p>
  );
}

export function InstructionText() {
  const steps = [
    "Draw a card and choose who will answer it.",
    "Before they say a word, predict their answer — and say why.",
    "They give their real answer.",
    "Talk about it. Then the turn passes on.",
  ];
  return (
    <div>
      <p className="font-serif text-2xl italic">How to play</p>
      <ol className="mt-3 space-y-2 text-[0.82rem] leading-snug">
        {steps.map((step, i) => (
          <li key={step} className="grid grid-cols-[1.1rem_minmax(0,1fr)]">
            <span className="font-serif text-burgundy">{i + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[0.72rem] leading-snug text-ink/65">
        No points, no winners. “I don't know” is always an answer.
      </p>
    </div>
  );
}
