import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { signLivekitToken } from "./livekit.server";

export type LivekitTokenResult =
  | { configured: true; url: string; token: string }
  | { configured: false };

/** Hands a video token only to someone who is in the room, and only when the room uses video. */
export const getLivekitToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ roomId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<LivekitTokenResult> => {
    // Runs as the caller, so these rows come back only for a member of the room.
    const { data: player } = await context.supabase
      .from("players")
      .select("id, display_name")
      .eq("room_id", data.roomId)
      .eq("user_id", context.userId)
      .neq("connection_status", "left")
      .maybeSingle();
    const { data: room } = await context.supabase
      .from("game_rooms")
      .select("id, communication_mode")
      .eq("id", data.roomId)
      .maybeSingle();
    if (!player || !room) throw new Error("NOT_A_MEMBER");
    if (room.communication_mode !== "chat_camera" && room.communication_mode !== "call") {
      throw new Error("This room doesn't use video.");
    }

    const url = process.env["LIVEKIT_URL"];
    const apiKey = process.env["LIVEKIT_API_KEY"];
    const apiSecret = process.env["LIVEKIT_API_SECRET"];
    if (!url || !apiKey || !apiSecret) return { configured: false };

    const token = await signLivekitToken({
      apiKey,
      apiSecret,
      room: `aok-${room.id}`,
      identity: player.id,
      name: player.display_name,
    });
    return { configured: true, url, token };
  });
