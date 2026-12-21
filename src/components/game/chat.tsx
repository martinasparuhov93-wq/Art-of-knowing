import { useEffect, useRef, useState, type FormEvent } from "react";
import { Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ChatMessage } from "@/hooks/use-room";
import type { PlayerRow } from "@/lib/game";
import { cn } from "@/lib/utils";

export function Chat({
  messages,
  players,
  myId,
  live,
  onSend,
  className,
}: {
  messages: ChatMessage[];
  players: PlayerRow[];
  myId: string;
  live: boolean;
  onSend: (text: string) => Promise<boolean>;
  className?: string;
}) {
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = text;
    if (!value.trim()) return;
    setText("");
    const sent = await onSend(value);
    if (!sent) setText(value);
  };

  return (
    <section className={cn("flex min-h-0 flex-col", className)} aria-label="Chat">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 className="eyebrow font-sans">Chat</h2>
        <span className="text-xs text-muted-foreground">{live ? "Live" : "Connecting…"}</span>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
        {messages.length === 0 ? (
          <p className="text-sm leading-relaxed text-muted-foreground">
            Nothing written yet. Messages aren't saved — they disappear when you leave or reload.
          </p>
        ) : (
          messages.map((m) => {
            const author = players.find((p) => p.id === m.playerId);
            if (!author) return null;
            const mine = m.playerId === myId;
            return (
              <div key={m.id} className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
                <span className="mb-0.5 text-[0.7rem] text-muted-foreground">
                  {mine ? "You" : author.display_name}
                </span>
                <p
                  className={cn(
                    "max-w-[85%] rounded-lg px-3 py-2 text-sm leading-snug break-words whitespace-pre-wrap",
                    mine ? "bg-primary text-primary-foreground" : "bg-secondary",
                  )}
                >
                  {m.text}
                </p>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>
      <form onSubmit={submit} className="flex gap-2 border-t border-border p-3">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write a message"
          aria-label="Message"
          maxLength={1000}
          className="h-11"
        />
        <Button type="submit" size="icon-lg" className="size-11 shrink-0" aria-label="Send message" disabled={!live}>
          <Send />
        </Button>
      </form>
    </section>
  );
}
