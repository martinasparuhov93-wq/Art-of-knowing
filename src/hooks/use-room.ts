import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { ABSENT_AFTER_MS, normalizeCode, type PlayerRow, type RoomRow } from "@/lib/game";
import { ensureGuestSession } from "@/lib/session";

export interface ChatMessage {
  id: string;
  playerId: string;
  text: string;
  at: number;
}

const PLAYER_COLUMNS = "id, room_id, user_id, display_name, seat, connection_status, last_seen_at";

export function useGuestSession() {
  return useQuery({ queryKey: ["guest-session"], queryFn: ensureGuestSession, staleTime: Infinity });
}

/**
 * Everything one participant needs about a room: the server's game state, the people in it,
 * who is online, and the live chat. Chat lives only in memory and is never saved.
 */
export function useRoom(rawCode: string) {
  const code = normalizeCode(rawCode);
  const queryClient = useQueryClient();
  const session = useGuestSession();
  const userId = session.data;

  const roomQuery = useQuery({
    queryKey: ["room", code],
    enabled: Boolean(userId),
    refetchInterval: 15_000,
    queryFn: async (): Promise<RoomRow | null> => {
      const { data, error } = await supabase
        .from("game_rooms")
        .select("*")
        .eq("room_code", code)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const room = roomQuery.data ?? null;
  const roomId = room?.id;

  const playersQuery = useQuery({
    queryKey: ["players", roomId],
    enabled: Boolean(roomId),
    refetchInterval: 30_000,
    queryFn: async (): Promise<PlayerRow[]> => {
      const { data, error } = await supabase
        .from("players")
        .select(PLAYER_COLUMNS)
        .eq("room_id", roomId ?? "")
        .order("seat");
      if (error) throw error;
      return data;
    },
  });

  const cardId = room?.current_card_id ?? null;
  const cardQuery = useQuery({
    queryKey: ["card", cardId],
    enabled: cardId !== null,
    staleTime: Infinity,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase
        .from("cards")
        .select("id, question")
        .eq("id", cardId ?? 0)
        .maybeSingle();
      if (error) throw error;
      return data?.question ?? null;
    },
  });

  const allPlayers = useMemo(() => playersQuery.data ?? [], [playersQuery.data]);
  const players = useMemo(
    () => allPlayers.filter((p) => p.connection_status !== "left"),
    [allPlayers],
  );
  const me = players.find((p) => p.user_id === userId) ?? null;
  const myId = me?.id;

  // Game state changes
  useEffect(() => {
    if (!roomId) return;
    let subscribedBefore = false;
    const channel = supabase
      .channel(`state-${roomId}-${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "game_rooms", filter: `id=eq.${roomId}` },
        (payload) => {
          queryClient.setQueryData(["room", code], payload.new as RoomRow);
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "players", filter: `room_id=eq.${roomId}` },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["players", roomId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "players", filter: `room_id=eq.${roomId}` },
        (payload) => {
          const next = payload.new as PlayerRow;
          queryClient.setQueryData<PlayerRow[]>(["players", roomId], (old) =>
            old?.some((p) => p.id === next.id)
              ? old.map((p) => (p.id === next.id ? { ...p, ...next } : p))
              : old,
          );
          // Someone leaving can end my membership; the room query then reports it.
          if (next.connection_status === "left") {
            void queryClient.invalidateQueries({ queryKey: ["room", code] });
          }
        },
      )
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (subscribedBefore) {
          // Changes that happened while offline are not replayed.
          void queryClient.invalidateQueries({ queryKey: ["room", code] });
          void queryClient.invalidateQueries({ queryKey: ["players", roomId] });
        }
        subscribedBefore = true;
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [roomId, code, queryClient]);

  // Presence and chat share one private channel that only room members may join
  const [online, setOnline] = useState<Set<string>>(new Set());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [live, setLive] = useState(false);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  useEffect(() => {
    if (!roomId || !myId) return;
    const channel = supabase.channel(`room:${roomId}`, {
      config: { private: true, broadcast: { self: true }, presence: { key: myId } },
    });
    channelRef.current = channel;
    channel
      .on("presence", { event: "sync" }, () => {
        setOnline(new Set(Object.keys(channel.presenceState())));
      })
      .on("broadcast", { event: "chat" }, ({ payload }) => {
        const p = payload as Partial<ChatMessage>;
        if (typeof p.id !== "string" || typeof p.playerId !== "string") return;
        if (typeof p.text !== "string" || typeof p.at !== "number") return;
        const message: ChatMessage = {
          id: p.id,
          playerId: p.playerId,
          text: p.text.slice(0, 1000),
          at: p.at,
        };
        setMessages((old) =>
          old.some((m) => m.id === message.id) ? old : [...old, message].slice(-200),
        );
      })
      .subscribe((status) => {
        setLive(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") void channel.track({ at: Date.now() });
      });
    return () => {
      channelRef.current = null;
      setLive(false);
      void supabase.removeChannel(channel);
    };
  }, [roomId, myId]);

  const sendChat = useCallback(
    async (text: string) => {
      const channel = channelRef.current;
      const trimmed = text.trim();
      if (!channel || !myId || !trimmed) return false;
      const result = await channel.send({
        type: "broadcast",
        event: "chat",
        payload: {
          id: crypto.randomUUID(),
          playerId: myId,
          text: trimmed.slice(0, 1000),
          at: Date.now(),
        },
      });
      return result === "ok";
    },
    [myId],
  );

  // Tell the server we're still here, so others can move on if we drop out
  useEffect(() => {
    if (!roomId || !myId) return;
    const beat = () => void supabase.rpc("heartbeat", { p_room: roomId });
    beat();
    const timer = window.setInterval(beat, 20_000);
    return () => window.clearInterval(timer);
  }, [roomId, myId]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, []);

  const isOnline = useCallback(
    (player: PlayerRow) =>
      online.has(player.id) || now - new Date(player.last_seen_at).getTime() < 30_000,
    [online, now],
  );
  /** Gone long enough that the others may continue without them. */
  const isAbsent = useCallback(
    (playerId: string | null) => {
      if (!playerId) return true;
      const player = players.find((p) => p.id === playerId);
      if (!player) return true;
      return (
        !online.has(player.id) &&
        now - new Date(player.last_seen_at).getTime() > ABSENT_AFTER_MS + 5_000
      );
    },
    [players, online, now],
  );

  return {
    code,
    userId,
    room,
    players,
    allPlayers,
    me,
    question: cardQuery.data ?? null,
    messages,
    sendChat,
    live,
    isOnline,
    isAbsent,
    loading: session.isPending || roomQuery.isPending || (Boolean(roomId) && playersQuery.isPending),
    failed: session.isError || roomQuery.isError,
  };
}

export type RoomState = ReturnType<typeof useRoom>;
