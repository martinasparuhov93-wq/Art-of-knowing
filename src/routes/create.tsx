import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormIntro, PageShell } from "@/components/game/page-shell";
import { supabase } from "@/integrations/supabase/client";
import { friendlyError } from "@/lib/game";
import { ensureGuestSession } from "@/lib/session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/create")({
  head: () => ({
    meta: [
      { title: "Create a room — The Art of Knowing" },
      { name: "description", content: "Open a private room for 2–4 people and invite them with a code or a link." },
      { property: "og:title", content: "Create a room — The Art of Knowing" },
      { property: "og:description", content: "Open a private room for 2–4 people and invite them with a code or a link." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CreateRoom,
});

function CreateRoom() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [max, setMax] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("Please enter the name the others will see.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await ensureGuestSession();
      const { data, error: failed } = await supabase.rpc("create_room", {
        p_name: name.trim(),
        p_max: max,
      });
      if (failed || !data) throw failed ?? new Error("No room code returned");
      await navigate({ to: "/room/$code", params: { code: data } });
    } catch (e) {
      setError(friendlyError(e));
      setBusy(false);
    }
  };

  return (
    <PageShell>
      <div className="grid gap-12 pt-6 md:grid-cols-2 md:gap-16 md:pt-14">
        <FormIntro
          kicker="A private room"
          title="Set the table."
          text="You'll get a code and a link to send to the people you want to play with. The room closes by itself after 24 hours."
        />
        <form onSubmit={submit} className="rise-in space-y-8" noValidate>
          <div className="space-y-2">
            <Label htmlFor="name">Your name</Label>
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={24}
              autoComplete="given-name"
              placeholder="What should the others call you?"
              className="h-12 text-base"
              aria-invalid={Boolean(error)}
            />
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">How many people, including you?</legend>
            <div className="grid grid-cols-3 gap-2">
              {[2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={max === n}
                  onClick={() => setMax(n)}
                  className={cn(
                    "h-14 cursor-pointer rounded-md border font-serif text-2xl transition-colors",
                    max === n ? "border-ink bg-ink text-ivory" : "border-input hover:border-ink/50",
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </fieldset>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div className="space-y-4">
            <Button type="submit" size="lg" className="h-12 w-full text-base" disabled={busy}>
              {busy ? "Opening the room…" : "Create the room"}
            </Button>
            <p className="text-sm text-muted-foreground">
              Invited by someone?{" "}
              <Link to="/join" className="text-foreground underline underline-offset-4">
                Join their room
              </Link>
            </p>
          </div>
        </form>
      </div>
    </PageShell>
  );
}
