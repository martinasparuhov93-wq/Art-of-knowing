import type { ReactNode } from "react";

import { Wordmark } from "./brand";

export function PageShell({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-6 sm:px-8">
        <Wordmark />
        {aside}
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-5 pb-16 sm:px-8">{children}</main>
    </div>
  );
}

export function FormIntro({ kicker, title, text }: { kicker: string; title: string; text: string }) {
  return (
    <div className="rise-in">
      <p className="eyebrow text-burgundy">{kicker}</p>
      <h1 className="mt-4 text-4xl leading-[1.05] sm:text-5xl">{title}</h1>
      <p className="mt-4 max-w-sm text-[0.95rem] leading-relaxed text-muted-foreground">{text}</p>
    </div>
  );
}
