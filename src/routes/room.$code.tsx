import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { EndScreen } from "@/components/game/end-screen";
import { Gameplay } from "@/components/game/gameplay";
import { Lobby } from "@/components/game/lobby";
import { FormIntro, PageShell } from "@/components/game/page-shell";
import { useRoomActions } from "@/hooks/use-room-actions";
import { useRoom, type RoomState } from "@/hooks/use-room";
import type { PlayerRow, RoomRow } from "@/lib/game";

export const Route = createFileRoute("/room/$code")({
  // The room lives on a live connection and a guest session that exist only in the browser.
  ssr: false,
  head: () => ({
    meta: [
      { title: "Your room — The Art of Knowing" },
      { name: "description", content: "A private room in The Art of Knowing." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "The Art of Knowing" },
      { property: "og:description", content: "A private room in The Art of Knowing." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RoomPage,
});

function RoomPage() {
  const { code } = Route.useParams();
  const state = useRoom(code);

  if (state.loading) {
    return (
      <PageShell>
        <p className="pt-20 text-center font-serif text-2xl italic text-muted-foreground">
          Opening the room…
        </p>
      </PageShell>
    );
  }

  if (!state.room || !state.me) {
    return (
      <PageShell>
        <div className="pt-6 md:pt-14">
          <FormIntro
            kicker="Private room"
            title="You're not at this table yet."
            text={
              state.failed
                ? "We couldn't reach the room. Check your connection and try again."
                : "This room is invitation-only, or it has already closed. If you have its code, join with your name."
            }
          />
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg" className="h-12">
              <Link to="/join" search={{ code: state.code }}>
                Join this room
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="h-12">
              <Link to="/create">Create a new room</Link>
            </Button>
          </div>
        </div>
      </PageShell>
    );
  }

  return <RoomView room={state.room} me={state.me} state={state} />;
}

function RoomView({ room, me, state }: { room: RoomRow; me: PlayerRow; state: RoomState }) {
  const navigate = useNavigate();
  const actions = useRoomActions(room.id, state.code);
  const onLeave = () => {
    void actions.call("leave_room").then(() => navigate({ to: "/" }));
  };

  if (room.status === "playing") {
    return <Gameplay room={room} me={me} state={state} actions={actions} onLeave={onLeave} />;
  }
  if (room.status === "ended") {
    return (
      <EndScreen
        room={room}
        me={me}
        hostName={state.players.find((p) => p.id === room.host_player_id)?.display_name ?? "The host"}
        hostAbsent={state.isAbsent(room.host_player_id)}
        actions={actions}
        onLeave={onLeave}
      />
    );
  }
  return <Lobby room={room} me={me} state={state} actions={actions} onLeave={onLeave} />;
}
