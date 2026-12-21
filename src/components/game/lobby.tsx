import { useState } from "react";
import { Check, Copy, Link2, MessageSquare, Phone, Video } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { RoomActions } from "@/hooks/use-room-actions";
import type { RoomState } from "@/hooks/use-room";
import { MODES, formatCode, type Mode, type PlayerRow, type RoomRow } from "@/lib/game";
import { cn } from "@/lib/utils";
import { PageShell } from "./page-shell";

const MODE_ICONS: Record<Mode, typeof Video> = {
  chat: MessageSquare,
  chat_camera: Video,
  call: Phone,
};

function CopyButton({ value, label, icon }: { value: string; label: string; icon: "copy" | "link" }) {
  const [copied, setCopied] = useState(false);
  const Icon = copied ? Check : icon === "link" ? Link2 : Copy;
  return (
    <Button
      variant="outline"
      className="h-11"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        } catch {
          toast.error("Couldn't copy. Select the text and copy it by hand.");
        }
      }}
    >
      <Icon />
      {copied ? "Copied" : label}
    </Button>
  );
}

export function Lobby({
  room,
  me,
  state,
  actions,
  onLeave,
}: {
  room: RoomRow;
  me: PlayerRow;
  state: RoomState;
  actions: RoomActions;
  onLeave: () => void;
}) {
  const { players, isOnline, isAbsent } = state;
  const isHost = room.host_player_id === me.id;
  const host = players.find((p) => p.id === room.host_player_id);
  const inviteLink =
    typeof window === "undefined" ? "" : `${window.location.origin}/join?code=${room.room_code}`;
  const emptySeats = Math.max(0, room.max_players - players.length);
  const blocker =
    players.length < 2
      ? "Waiting for at least one more person."
      : !room.communication_mode
        ? "Choose how you'd like to talk."
        : null;

  return (
    <PageShell
      aside={
        <Button variant="ghost" onClick={onLeave}>
          Leave
        </Button>
      }
    >
      <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
        <div className="rise-in">
          <p className="eyebrow text-burgundy">The lobby</p>
          <h1 className="mt-4 text-4xl leading-[1.05] sm:text-5xl">
            Gather <em>your people.</em>
          </h1>

          <div className="mt-8 border-y border-border py-6">
            <p className="eyebrow text-muted-foreground">Room code</p>
            <p className="mt-2 font-serif text-4xl tracking-[0.08em]" data-testid="room-code">
              {formatCode(room.room_code)}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <CopyButton value={inviteLink} label="Copy invitation link" icon="link" />
              <CopyButton value={formatCode(room.room_code)} label="Copy code" icon="copy" />
            </div>
            <p className="mt-3 text-xs leading-relaxed break-all text-muted-foreground">{inviteLink}</p>
          </div>

          <div className="mt-8">
            <p className="eyebrow text-muted-foreground">
              At the table · {players.length} of {room.max_players}
            </p>
            <ul className="mt-3 divide-y divide-border border-y border-border">
              {players.map((p) => (
                <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
                  <span className="truncate font-serif text-xl">
                    {p.display_name}
                    {p.id === me.id ? <span className="text-muted-foreground"> — you</span> : null}
                  </span>
                  <span className="flex items-center gap-3 text-xs text-muted-foreground">
                    {p.id === room.host_player_id ? <span className="eyebrow text-burgundy">Host</span> : null}
                    <span className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          isOnline(p) ? "bg-burgundy" : "bg-foreground/25",
                        )}
                      />
                      {isOnline(p) ? "Connected" : "Away"}
                    </span>
                  </span>
                </li>
              ))}
              {Array.from({ length: emptySeats }, (_, i) => (
                <li key={`empty-${i}`} className="py-3 font-serif text-xl text-muted-foreground/60 italic">
                  An empty chair
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="rise-in">
          <p className="eyebrow text-muted-foreground">How you'll talk</p>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {isHost
              ? "Choose what suits everyone. It changes how you talk, never how the game is played."
              : `${host?.display_name ?? "The host"} chooses this for the room. It never changes how the game is played.`}
          </p>
          <div className="mt-4 space-y-3" role="radiogroup" aria-label="Communication mode">
            {MODES.map((mode) => {
              const Icon = MODE_ICONS[mode.id];
              const selected = room.communication_mode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={!isHost || actions.busy}
                  onClick={() => void actions.setMode(mode.id)}
                  className={cn(
                    "grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-4 rounded-lg border bg-card p-4 text-left transition-colors",
                    selected ? "border-ink shadow-soft" : "border-border",
                    isHost ? "cursor-pointer hover:border-ink/50" : "cursor-default",
                    !isHost && !selected && "opacity-60",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-10 items-center justify-center rounded-full border",
                      selected ? "border-ink bg-ink text-ivory" : "border-border",
                    )}
                  >
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-serif text-xl">{mode.name}</span>
                      {mode.recommended ? (
                        <span className="eyebrow text-[0.6rem] text-burgundy">Recommended</span>
                      ) : null}
                    </span>
                    <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                      {mode.description}
                    </span>
                    <span className="mt-2 block text-xs text-foreground/70">{mode.needs}</span>
                  </span>
                  <span
                    className={cn(
                      "mt-1 flex size-5 items-center justify-center rounded-full border",
                      selected ? "border-ink bg-ink text-ivory" : "border-input",
                    )}
                  >
                    {selected ? <Check className="size-3" /> : null}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
            Cameras and microphones never switch on by themselves. Nothing you say or show is
            recorded, and chat messages aren't saved.
          </p>

          <div className="mt-8 border-t border-border pt-6">
            {isHost ? (
              <>
                <Button
                  size="lg"
                  className="h-12 w-full text-base"
                  disabled={Boolean(blocker) || actions.busy}
                  onClick={() => void actions.call("start_game")}
                >
                  Start the game
                </Button>
                {blocker ? <p className="mt-3 text-sm text-muted-foreground">{blocker}</p> : null}
              </>
            ) : isAbsent(room.host_player_id) ? (
              <>
                <p className="text-sm text-muted-foreground">The host seems to have left.</p>
                <Button className="mt-3 h-12 w-full" onClick={() => void actions.call("claim_host")}>
                  Take over as host
                </Button>
              </>
            ) : (
              <p className="font-serif text-xl italic">
                Waiting for {host?.display_name ?? "the host"} to start the game…
              </p>
            )}
          </div>
        </div>
      </div>
    </PageShell>
  );
}
