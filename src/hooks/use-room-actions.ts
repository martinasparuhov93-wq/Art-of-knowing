import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { friendlyError } from "@/lib/game";

type RoomRpc =
  | "begin_play"
  | "draw_card"
  | "complete_prediction"
  | "complete_answer"
  | "next_turn"
  | "recover_turn"
  | "claim_host"
  | "start_game"
  | "end_session"
  | "return_to_lobby"
  | "leave_room";

/** Every game action is a checked server step; the screen never changes game state itself. */
export function useRoomActions(roomId: string, code: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (run: () => PromiseLike<{ error: unknown }>) => {
      const { error } = await run();
      if (error) throw error;
    },
    onError: (error) => toast.error(friendlyError(error)),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["room", code] });
      void queryClient.invalidateQueries({ queryKey: ["players", roomId] });
    },
  });

  // Resolves to whether the step went through; failures are already shown as a toast.
  const run = (fn: () => PromiseLike<{ error: unknown }>) =>
    mutation.mutateAsync(fn).then(
      () => true,
      () => false,
    );

  return {
    busy: mutation.isPending,
    call: (rpc: RoomRpc) => run(() => supabase.rpc(rpc, { p_room: roomId })),
    selectAnswerer: (playerId: string) =>
      run(() => supabase.rpc("select_answerer", { p_room: roomId, p_player: playerId })),
    setMode: (mode: string) =>
      run(() => supabase.rpc("set_communication_mode", { p_room: roomId, p_mode: mode })),
  };
}

export type RoomActions = ReturnType<typeof useRoomActions>;
