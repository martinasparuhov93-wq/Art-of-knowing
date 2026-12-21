import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormIntro, PageShell } from "@/components/game/page-shell";
import { supabase } from "@/integrations/supabase/client";
import { formatCode, friendlyError, normalizeCode } from "@/lib/game";
import { ensureGuestSession } from "@/lib/session";

export const Route = createFileRoute("/join")({
  validateSearch: (search: Record<string, unknown>): { code?: string } => {
    const code = search["code"];
    return typeof code === "string" && code ? { code } : {};
  },
  head: () => ({
    meta: [
      { title: "Join a room — The Art of Knowing" },
      { name: "description", content: "Enter the room code you were sent and take your seat at the table." },
      { property: "og:title", content: "You're invited — The Art of Knowing" },
      { property: "og:description", content: "How well do you think you know the other person? Join the room and find out." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: JoinRoom,
});

function JoinRoom() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [code, setCode] = useState(search.code ? formatCode(search.code) : "");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (normalizeCode(code).length !== 8) {
      setError("A room code has 8 letters and numbers, like ABCD-2345.");
      return;
    }
    if (!name.trim()) {
      setError("Please enter the name the others will see.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await ensureGuestSession();
      const { data, error: failed } = await supabase.rpc("join_room", {
        p_code: code,
        p_name: name.trim(),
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
          kicker="You're invited"
          title="Take your seat."
          text="Enter the code you were sent. No account, no email — just the name you'd like to go by."
        />
        <form onSubmit={submit} className="rise-in space-y-8" noValidate>
          <div className="space-y-2">
            <Label htmlFor="code">Room code</Label>
            <Input
              id="code"
              value={code}
              onChange={(e) => setCode(formatCode(e.target.value).slice(0, 9))}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              placeholder="ABCD-2345"
              className="h-14 font-serif text-2xl tracking-[0.12em] md:text-2xl"
            />
          </div>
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
            />
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div className="space-y-4">
            <Button type="submit" size="lg" className="h-12 w-full text-base" disabled={busy}>
              {busy ? "Joining…" : "Join the room"}
            </Button>
            <p className="text-sm text-muted-foreground">
              No code yet?{" "}
              <Link to="/create" className="text-foreground underline underline-offset-4">
                Create your own room
              </Link>
            </p>
          </div>
        </form>
      </div>
    </PageShell>
  );
}
