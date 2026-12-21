import { useEffect, useState } from "react";
import { MessageSquare } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useMedia } from "@/hooks/use-media";
import type { RoomActions } from "@/hooks/use-room-actions";
import type { RoomState } from "@/hooks/use-room";
import {
  DECK_SIZE,
  PHASE_STEPS,
  modeName,
  roleOf,
  turnView,
  type Mode,
  type Phase,
  type PlayerRow,
  type RoomRow,
} from "@/lib/game";
import { cn } from "@/lib/utils";
import { Mark } from "./brand";
import { Chat } from "./chat";
import { MediaPanel } from "./media-panel";
import { PlayerChips } from "./players";
import { InstructionText, QuestionCard, QuestionText } from "./question-card";

function Steps({ phase }: { phase: Phase }) {
  const current = PHASE_STEPS.findIndex((s) => s.phase === phase);
  return (
    <ol className="flex items-center justify-center gap-2 sm:gap-3" aria-label="Steps of a turn">
      {PHASE_STEPS.map((step, i) => (
        <li
          key={step.phase}
          aria-current={i === current ? "step" : undefined}
          className={cn(
            "eyebrow flex items-center gap-2 text-[0.6rem] sm:gap-3 sm:text-[0.65rem]",
            i === current ? "text-rose" : i < current ? "text-foreground/70" : "text-foreground/35",
          )}
        >
          {i > 0 ? <span className="h-px w-3 bg-current opacity-50 sm:w-5" /> : null}
          {step.label}
        </li>
      ))}
    </ol>
  );
}

function Confirm({
  trigger,
  title,
  text,
  confirm,
  onConfirm,
}: {
  trigger: string;
  title: string;
  text: string;
  confirm: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" className="h-9">
          {trigger}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="font-serif text-2xl font-normal">{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Stay</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function Gameplay({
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
  const { players, question, messages, sendChat, live, isOnline, isAbsent } = state;
  const media = useMedia(room.id);
  const phase = room.phase as Phase;
  const mode = (room.communication_mode ?? "chat") as Mode;
  const isHost = room.host_player_id === me.id;
  const role = roleOf(room, me.id);
  const nameOf = (id: string | null) =>
    state.allPlayers.find((p) => p.id === id)?.display_name ?? "Someone";
  const activeName = nameOf(room.current_player_id);
  const answererName = nameOf(room.answerer_player_id);
  const view = turnView({ phase, role, isHost, activeName, answererName });
  const others = players.filter((p) => p.id !== me.id);

  // Someone the game is waiting on has dropped out: the others may carry on.
  const stuckOn =
    role !== "active" && isAbsent(room.current_player_id)
      ? activeName
      : (phase === "predict" || phase === "answer") &&
          role !== "answerer" &&
          isAbsent(room.answerer_player_id)
        ? answererName
        : null;

  const [chatOpen, setChatOpen] = useState(false);
  const [seen, setSeen] = useState(0);
  useEffect(() => {
    if (chatOpen) setSeen(messages.length);
  }, [chatOpen, messages.length]);
  const unread = Math.max(0, messages.length - seen);

  const chat = (className: string) => (
    <Chat
      messages={messages}
      players={state.allPlayers}
      myId={me.id}
      live={live}
      onSend={sendChat}
      className={className}
    />
  );

  return (
    <div className="dark flex min-h-dvh flex-col bg-background text-foreground lg:h-dvh">
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Mark className="h-4 shrink-0 text-rose" />
          <p className="eyebrow truncate text-muted-foreground">
            {room.turn_number > 0 ? `Card ${room.turn_number} of ${DECK_SIZE}` : "The Art of Knowing"}
            <span className="hidden sm:inline"> · {modeName(room.communication_mode)}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center">
          {isHost ? (
            <Confirm
              trigger="End session"
              title="End this session?"
              text="The game closes for everyone. You can reopen the lobby afterwards."
              confirm="End session"
              onConfirm={() => void actions.call("end_session")}
            />
          ) : null}
          <Confirm
            trigger="Leave"
            title="Leave the room?"
            text="The others can keep playing without you."
            confirm="Leave"
            onConfirm={onLeave}
          />
        </div>
      </header>

      <div className="grid min-h-0 flex-1 gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_minmax(0,1fr)]">
        {mode === "chat" ? null : (
          <div className="lg:col-start-2 lg:row-start-1">
            <MediaPanel mode={mode} media={media} players={state.allPlayers} />
          </div>
        )}

        <main className="flex min-h-0 flex-col items-center gap-5 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:justify-center lg:gap-7">
          <PlayerChips
            players={players}
            myId={me.id}
            activeId={room.current_player_id}
            answererId={room.answerer_player_id}
            isOnline={isOnline}
          />
          {phase === "instructions" ? null : <Steps phase={phase} />}

          <QuestionCard faceUp={view.cardFaceUp}>
            {phase === "instructions" ? (
              <InstructionText />
            ) : view.cardFaceUp && question ? (
              <QuestionText>{question}</QuestionText>
            ) : null}
          </QuestionCard>

          <div className="w-full max-w-md text-center" aria-live="polite">
            <h1 className="text-2xl leading-tight text-balance sm:text-3xl" data-testid="turn-title">
              {view.title}
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
              {view.hint}
            </p>

            {view.choosesAnswerer ? (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {others.map((p) => (
                  <Button
                    key={p.id}
                    className="h-12 min-w-28 px-6 text-base"
                    disabled={actions.busy}
                    onClick={() => void actions.selectAnswerer(p.id)}
                  >
                    Ask {p.display_name}
                  </Button>
                ))}
              </div>
            ) : null}

            {view.action ? (
              <Button
                className="mt-4 h-12 px-8 text-base"
                disabled={actions.busy}
                onClick={() => {
                  if (view.action) void actions.call(view.action.rpc);
                }}
              >
                {view.action.label}
              </Button>
            ) : null}

            {stuckOn ? (
              <div className="mt-5 rounded-lg border border-border p-4">
                <p className="text-sm text-muted-foreground">
                  {stuckOn} seems to have lost their connection.
                </p>
                <Button
                  variant="outline"
                  className="mt-3 h-11"
                  disabled={actions.busy}
                  onClick={() => void actions.call("recover_turn")}
                >
                  Continue without them
                </Button>
              </div>
            ) : null}

            {!isHost && isAbsent(room.host_player_id) ? (
              <Button
                variant="link"
                className="mt-3"
                onClick={() => void actions.call("claim_host")}
              >
                The host has left — take over as host
              </Button>
            ) : null}
          </div>
        </main>

        <div className="hidden min-h-0 rounded-lg border border-border bg-card lg:col-start-2 lg:row-start-2 lg:flex">
          {chat("w-full")}
        </div>
      </div>

      <div className="sticky bottom-0 border-t border-border bg-background p-3 lg:hidden">
        <Sheet open={chatOpen} onOpenChange={setChatOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" className="h-12 w-full">
              <MessageSquare />
              Chat
              {unread > 0 ? (
                <span className="rounded-full bg-rose px-2 py-0.5 text-xs text-ink">{unread} new</span>
              ) : null}
            </Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="dark flex h-[75dvh] flex-col gap-0 bg-background p-0 text-foreground">
            <SheetHeader className="sr-only">
              <SheetTitle>Chat</SheetTitle>
              <SheetDescription>Messages between the people in this room</SheetDescription>
            </SheetHeader>
            {chat("min-h-0 flex-1")}
          </SheetContent>
        </Sheet>
      </div>
    </div>
  );
}
