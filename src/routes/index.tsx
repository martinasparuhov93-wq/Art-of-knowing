import { createFileRoute, Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { Mark, Wordmark } from "@/components/game/brand";
import { QuestionCard, QuestionText } from "@/components/game/question-card";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "The Art of Knowing — How well do you know the other person?" },
      {
        name: "description",
        content:
          "A conversation game for 2–4 people about understanding, trust and intimacy. Predict the other person's answer before you hear it.",
      },
      { property: "og:title", content: "The Art of Knowing" },
      {
        property: "og:description",
        content: "How well do you think you know the other person? Predict first. Then listen.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const STEPS = [
  { title: "Draw", text: "One shared deck of 120 questions. No categories, no levels. You never know what comes next." },
  { title: "Choose", text: "Pick the person who will answer. They keep their answer to themselves." },
  { title: "Predict", text: "Say what you believe they'll answer — and why you think so." },
  { title: "Listen", text: "They give their real answer. Then everyone talks about the distance between the two." },
];

function Landing() {
  return (
    <div className="bg-background">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-6 sm:px-8">
        <Wordmark />
        <div className="flex items-center gap-4">
          <span className="eyebrow rounded-full border border-border px-2.5 py-1 text-[0.6rem]">18+</span>
          <Link to="/join" className="text-sm underline-offset-4 hover:underline">
            Join a room
          </Link>
        </div>
      </header>

      <section className="mx-auto grid max-w-6xl gap-14 px-5 pt-10 pb-20 sm:px-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-center lg:pt-20 lg:pb-28">
        <div className="rise-in">
          <p className="eyebrow text-burgundy">A conversation game for two to four</p>
          <h1 className="mt-6 text-[3.4rem] leading-[0.95] sm:text-7xl lg:text-[6.5rem]">
            The Art
            <br />
            of <em className="text-burgundy">Knowing</em>
          </h1>
          <p className="mt-8 max-w-md font-serif text-2xl leading-snug italic sm:text-3xl">
            How well do you think you know the other person?
          </p>
          <p className="mt-5 max-w-md text-base leading-relaxed text-muted-foreground">
            A conversation game about understanding, trust, intimacy and the things we discover
            about one another.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-4">
            <Button asChild size="lg" className="h-13 rounded-full px-9 py-4 text-base">
              <Link to="/create">Start Game</Link>
            </Button>
            <Button asChild variant="ghost" size="lg" className="h-13 rounded-full px-6 py-4 text-base">
              <Link to="/join">I have a room code</Link>
            </Button>
          </div>
          <p className="mt-5 text-xs text-muted-foreground">
            For adults only. No account needed. Nothing you say is recorded.
          </p>
        </div>

        <div className="relative mx-auto flex h-[26rem] w-full max-w-sm items-center justify-center sm:h-[30rem]">
          <QuestionCard faceUp={false} className="absolute -rotate-[9deg] translate-x-[-14%] translate-y-[4%]" />
          <QuestionCard faceUp className="absolute rotate-[5deg] translate-x-[8%]">
            <QuestionText>Коя твоя черта според теб хората тълкуват погрешно най-често?</QuestionText>
          </QuestionCard>
        </div>
      </section>

      <section className="border-y border-border">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
          <p className="eyebrow text-muted-foreground">How a turn unfolds</p>
          <h2 className="mt-4 max-w-2xl text-3xl leading-tight sm:text-5xl">
            You don't answer first. <em>You guess first.</em>
          </h2>
          <ol className="mt-12 grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-8">
            {STEPS.map((step, i) => (
              <li key={step.title} className="border-t border-ink/30 pt-5">
                <span className="font-serif text-sm text-burgundy">0{i + 1}</span>
                <h3 className="mt-2 text-2xl">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="dark bg-background text-foreground">
        <div className="mx-auto max-w-4xl px-5 py-20 text-center sm:px-8 sm:py-28">
          <Mark className="mx-auto h-7 text-rose" />
          <p className="mt-8 font-serif text-3xl leading-[1.2] text-balance sm:text-5xl">
            You don't just get to know other people. You discover how accurately you{" "}
            <em className="text-rose">understand</em> them.
          </p>
          <p className="mx-auto mt-8 max-w-md text-sm leading-relaxed text-muted-foreground">
            No points, no winners, no forced answers. The moment between the prediction and the
            real answer is the whole game.
          </p>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:px-8 sm:py-20 md:grid-cols-3">
        {[
          {
            title: "For whoever is at the table",
            text: "Friends, people who have just met, partners, any shape of relationship. The cards assume nothing about you.",
          },
          {
            title: "Direct, and respectful",
            text: "Personality, love, sex, trust, money, strange hypotheticals. Asked plainly, with your boundaries intact.",
          },
          {
            title: "Private by design",
            text: "Rooms are invitation-only and close after 24 hours. Calls aren't recorded. Chat messages aren't saved.",
          },
        ].map((item) => (
          <div key={item.title}>
            <h3 className="text-2xl">{item.title}</h3>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{item.text}</p>
          </div>
        ))}
      </section>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 sm:px-8">
          <Wordmark />
          <Button asChild className="rounded-full px-7">
            <Link to="/create">Start Game</Link>
          </Button>
        </div>
      </footer>
    </div>
  );
}
