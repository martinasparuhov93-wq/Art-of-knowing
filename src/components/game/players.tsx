import { cn } from "@/lib/utils";
import type { PlayerRow } from "@/lib/game";

export function PlayerChips({
  players,
  myId,
  activeId,
  answererId,
  isOnline,
}: {
  players: PlayerRow[];
  myId: string;
  activeId: string | null;
  answererId: string | null;
  isOnline: (p: PlayerRow) => boolean;
}) {
  return (
    <ul className="flex flex-wrap justify-center gap-2" aria-label="Participants">
      {players.map((p) => {
        const role = p.id === activeId ? "Asking" : p.id === answererId ? "Answering" : null;
        return (
          <li
            key={p.id}
            className={cn(
              "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
              p.id === activeId
                ? "border-rose/70 bg-rose/15"
                : p.id === answererId
                  ? "border-foreground/40"
                  : "border-border",
            )}
          >
            <span
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                isOnline(p) ? "bg-rose" : "bg-foreground/25",
              )}
              title={isOnline(p) ? "Connected" : "Disconnected"}
            />
            <span className="max-w-28 truncate">
              {p.display_name}
              {p.id === myId ? " (you)" : ""}
            </span>
            {role ? <span className="eyebrow text-[0.6rem] text-rose">{role}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
