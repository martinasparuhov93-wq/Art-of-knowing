import { Button } from "@/components/ui/button";
import type { RoomActions } from "@/hooks/use-room-actions";
import type { PlayerRow, RoomRow } from "@/lib/game";
import { Mark } from "./brand";

export function EndScreen({
  room,
  me,
  hostName,
  hostAbsent,
  actions,
  onLeave,
}: {
  room: RoomRow;
  me: PlayerRow;
  hostName: string;
  hostAbsent: boolean;
  actions: RoomActions;
  onLeave: () => void;
}) {
  const isHost = room.host_player_id === me.id;
  return (
    <div className="dark flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-16 text-center text-foreground">
      <Mark className="h-7 text-rose" />
      <p className="eyebrow mt-8 text-muted-foreground">The session has ended</p>
      <h1 className="rise-in mt-6 max-w-xl text-4xl leading-[1.1] text-balance sm:text-6xl">
        Every conversation reveals <em>something new.</em>
      </h1>
      <p className="mt-6 max-w-sm text-sm leading-relaxed text-muted-foreground">
        {room.turn_number === 1 ? "One card" : `${room.turn_number} cards`} drawn. Nothing that was
        said here has been saved.
      </p>
      <div className="mt-10 flex w-full max-w-xs flex-col gap-3">
        {isHost ? (
          <>
            <Button
              className="h-12 text-base"
              disabled={actions.busy}
              onClick={async () => {
                if (await actions.call("return_to_lobby")) await actions.call("start_game");
              }}
            >
              Start another session
            </Button>
            <Button
              variant="outline"
              className="h-12"
              disabled={actions.busy}
              onClick={() => void actions.call("return_to_lobby")}
            >
              Return to the lobby
            </Button>
          </>
        ) : hostAbsent ? (
          <Button className="h-12" onClick={() => void actions.call("claim_host")}>
            Take over as host
          </Button>
        ) : (
          <p className="font-serif text-lg italic">
            {hostName} can reopen the lobby or start another session.
          </p>
        )}
        <Button variant="ghost" className="h-12" onClick={onLeave}>
          Leave the room
        </Button>
      </div>
    </div>
  );
}
