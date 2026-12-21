import type { Database } from "@/integrations/supabase/types";

export type RoomRow = Database["public"]["Tables"]["game_rooms"]["Row"];
export type PlayerRow = Pick<
  Database["public"]["Tables"]["players"]["Row"],
  "id" | "room_id" | "user_id" | "display_name" | "seat" | "connection_status" | "last_seen_at"
>;

export type Phase = "instructions" | "draw" | "select" | "predict" | "answer" | "conversation";
export type Role = "active" | "answerer" | "other";
export type Mode = "chat" | "chat_camera" | "call";
export type TurnAction =
  | "begin_play"
  | "draw_card"
  | "complete_prediction"
  | "complete_answer"
  | "next_turn";

export const DECK_SIZE = 120;
export const ABSENT_AFTER_MS = 60_000;

export const PHASE_STEPS: { phase: Phase; label: string }[] = [
  { phase: "draw", label: "Draw" },
  { phase: "select", label: "Choose" },
  { phase: "predict", label: "Predict" },
  { phase: "answer", label: "Answer" },
  { phase: "conversation", label: "Talk" },
];

/** Room codes are 8 characters; people type them with spaces, dashes and lower case. */
export function normalizeCode(input: string): string {
  return input.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function formatCode(code: string): string {
  const c = normalizeCode(code);
  return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

export function roleOf(
  room: Pick<RoomRow, "current_player_id" | "answerer_player_id">,
  myId: string,
): Role {
  if (room.current_player_id === myId) return "active";
  if (room.answerer_player_id === myId) return "answerer";
  return "other";
}

export interface TurnView {
  title: string;
  hint: string;
  /** The one step this person may take now, or null when they wait. */
  action: { rpc: TurnAction; label: string } | null;
  /** Whether this person sees the question. */
  cardFaceUp: boolean;
  /** Whether this person picks who answers. */
  choosesAnswerer: boolean;
}

/**
 * What one participant sees and may do at each step of a turn.
 * The order is fixed: draw, choose who answers, predict, answer, talk, pass the turn.
 * The answer step never opens before the prediction is confirmed.
 */
export function turnView(input: {
  phase: Phase;
  role: Role;
  isHost: boolean;
  activeName: string;
  answererName: string;
}): TurnView {
  const { phase, role, isHost, activeName: a, answererName: b } = input;
  const wait = { action: null, choosesAnswerer: false };
  switch (phase) {
    case "instructions":
      return {
        title: "Before the first card",
        hint:
          role === "active" || isHost
            ? "Read the card together, then begin."
            : `${a} begins when everyone has read the card.`,
        action: role === "active" || isHost ? { rpc: "begin_play", label: "Begin" } : null,
        cardFaceUp: true,
        choosesAnswerer: false,
      };
    case "draw":
      return role === "active"
        ? {
            title: "It's your turn",
            hint: "Draw a card from the deck.",
            action: { rpc: "draw_card", label: "Draw a card" },
            cardFaceUp: false,
            choosesAnswerer: false,
          }
        : {
            ...wait,
            title: `${a}'s turn`,
            hint: `${a} is about to draw a card.`,
            cardFaceUp: false,
          };
    case "select":
      return role === "active"
        ? {
            title: "Who should answer this?",
            hint: "Choose one person. They keep their answer to themselves for now.",
            action: null,
            cardFaceUp: true,
            choosesAnswerer: true,
          }
        : {
            ...wait,
            title: `${a} has drawn a card`,
            hint: `${a} is choosing who will answer it.`,
            cardFaceUp: false,
          };
    case "predict":
      if (role === "active")
        return {
          title: `Predict ${b}'s answer`,
          hint: `Say what you think ${b} will answer, and why. ${b} stays quiet until you're done.`,
          action: { rpc: "complete_prediction", label: "I've made my prediction" },
          cardFaceUp: true,
          choosesAnswerer: false,
        };
      if (role === "answerer")
        return {
          ...wait,
          title: "Keep your answer to yourself",
          hint: `${a} is predicting what you'll say. Don't reveal it or hint at it yet.`,
          cardFaceUp: true,
        };
      return {
        ...wait,
        title: `${a} is predicting`,
        hint: `${a} says what ${b} will answer, before ${b} says a word.`,
        cardFaceUp: true,
      };
    case "answer":
      if (role === "answerer")
        return {
          title: "Now, your real answer",
          hint: "Say what's true for you. “I don't know” and “I haven't thought about it” are real answers.",
          action: { rpc: "complete_answer", label: "I've answered" },
          cardFaceUp: true,
          choosesAnswerer: false,
        };
      return {
        ...wait,
        title: `${b} answers`,
        hint:
          role === "active"
            ? `Your prediction is made. Listen to what ${b} actually says.`
            : `The prediction is made. ${b} gives the real answer.`,
        cardFaceUp: true,
      };
    case "conversation":
      return {
        title: "Talk about it",
        hint:
          role === "active"
            ? "How close was the prediction? Everyone can join in. Pass the turn when the conversation winds down."
            : `How close was the prediction? Everyone can join in. ${a} passes the turn when you're done.`,
        action: role === "active" ? { rpc: "next_turn", label: "Pass the turn" } : null,
        cardFaceUp: true,
        choosesAnswerer: false,
      };
  }
}

const ERRORS: Record<string, string> = {
  ROOM_NOT_FOUND: "We couldn't find that room. Check the code, or ask for a new invitation — rooms close after 24 hours.",
  ROOM_FULL: "This room is already full.",
  GAME_IN_PROGRESS: "This game has already started, so new people can't join right now.",
  INVALID_NAME: "Please enter a name between 1 and 24 characters.",
  INVALID_MAX_PLAYERS: "A room holds between 2 and 4 people.",
  NOT_A_MEMBER: "You're not part of this room.",
  NOT_SIGNED_IN: "Your session ended. Please reload the page.",
  HOST_ONLY: "Only the host can do that.",
  NOT_YOUR_TURN: "That step belongs to someone else right now.",
  INVALID_STATE: "The game has already moved on.",
  INVALID_PLAYER: "Choose someone else who is in the room.",
  NOT_ENOUGH_PLAYERS: "You need at least two people to start.",
  MODE_REQUIRED: "Choose how you'd like to talk before starting.",
  PLAYER_PRESENT: "They're back — no need to continue without them.",
  HOST_PRESENT: "The host is back.",
};

export function friendlyError(error: unknown): string {
  const message =
    error && typeof error === "object" && "message" in error ? String(error.message) : "";
  for (const [code, text] of Object.entries(ERRORS)) {
    if (message.includes(code)) return text;
  }
  return "Something went wrong. Please try again.";
}

export const MODES: {
  id: Mode;
  name: string;
  description: string;
  needs: string;
  recommended: boolean;
}[] = [
  {
    id: "chat",
    name: "Chat",
    description: "Text only. Ideal when you're in the same room, or prefer to write.",
    needs: "No camera, no microphone",
    recommended: false,
  },
  {
    id: "chat_camera",
    name: "Chat + Camera",
    description: "See each other and write. Microphones stay off unless someone turns theirs on.",
    needs: "Camera · microphone optional",
    recommended: false,
  },
  {
    id: "call",
    name: "Call + Camera + Chat",
    description: "Voice, video and chat. The closest thing to sitting at the same table.",
    needs: "Camera and microphone",
    recommended: true,
  },
];

export function modeName(mode: string | null): string {
  return MODES.find((m) => m.id === mode)?.name ?? "Not chosen yet";
}
