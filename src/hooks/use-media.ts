import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { Room, Track } from "livekit-client";

import { getLivekitToken } from "@/lib/livekit.functions";

export type MediaStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "unconfigured"
  | "error";

export interface MediaTile {
  playerId: string;
  isLocal: boolean;
  video: Track | null;
  audio: Track | null;
  cameraOn: boolean;
  micOn: boolean;
}

/**
 * Audio and video for a room. Nothing connects and no device is requested until join() is
 * called from a button press. Nothing is recorded.
 */
export function useMedia(roomId: string) {
  const fetchToken = useServerFn(getLivekitToken);
  const roomRef = useRef<Room | null>(null);
  const sourcesRef = useRef<{ camera: Track.Source; microphone: Track.Source } | null>(null);
  const [status, setStatus] = useState<MediaStatus>("idle");
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [, bump] = useReducer((n: number) => n + 1, 0);

  const leave = useCallback(() => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) void room.disconnect();
    setStatus((s) => (s === "unconfigured" ? s : "idle"));
  }, []);

  useEffect(() => leave, [leave]);

  const join = useCallback(
    async (wanted: { camera: boolean; mic: boolean }) => {
      if (roomRef.current) return;
      setStatus("connecting");
      setDeviceError(null);
      try {
        const result = await fetchToken({ data: { roomId } });
        if (!result.configured) {
          setStatus("unconfigured");
          return;
        }
        const lk = await import("livekit-client");
        sourcesRef.current = {
          camera: lk.Track.Source.Camera,
          microphone: lk.Track.Source.Microphone,
        };
        const room = new lk.Room({ adaptiveStream: true, dynacast: true });
        roomRef.current = room;
        const refresh = () => bump();
        room
          .on(lk.RoomEvent.TrackSubscribed, refresh)
          .on(lk.RoomEvent.TrackUnsubscribed, refresh)
          .on(lk.RoomEvent.TrackMuted, refresh)
          .on(lk.RoomEvent.TrackUnmuted, refresh)
          .on(lk.RoomEvent.LocalTrackPublished, refresh)
          .on(lk.RoomEvent.LocalTrackUnpublished, refresh)
          .on(lk.RoomEvent.ParticipantConnected, refresh)
          .on(lk.RoomEvent.ParticipantDisconnected, refresh)
          .on(lk.RoomEvent.Reconnecting, () => setStatus("reconnecting"))
          .on(lk.RoomEvent.Reconnected, () => setStatus("connected"))
          .on(lk.RoomEvent.Disconnected, () => {
            if (roomRef.current === room) roomRef.current = null;
            setStatus("idle");
          });
        await room.connect(result.url, result.token);
        setStatus("connected");
        try {
          if (wanted.camera) await room.localParticipant.setCameraEnabled(true);
          if (wanted.mic) await room.localParticipant.setMicrophoneEnabled(true);
        } catch {
          setDeviceError(
            "Your browser didn't allow the camera or microphone. You can allow it in the address bar and try again.",
          );
        }
        bump();
      } catch (error) {
        console.error(error);
        roomRef.current = null;
        setStatus("error");
      }
    },
    [fetchToken, roomId],
  );

  const toggle = useCallback(async (device: "camera" | "mic") => {
    const local = roomRef.current?.localParticipant;
    if (!local) return;
    setDeviceError(null);
    try {
      if (device === "camera") await local.setCameraEnabled(!local.isCameraEnabled);
      else await local.setMicrophoneEnabled(!local.isMicrophoneEnabled);
    } catch {
      setDeviceError(
        `Your browser didn't allow the ${device === "camera" ? "camera" : "microphone"}. You can allow it in the address bar and try again.`,
      );
    }
    bump();
  }, []);

  const tiles: MediaTile[] = [];
  const room = roomRef.current;
  const sources = sourcesRef.current;
  if (room && sources && (status === "connected" || status === "reconnecting")) {
    const everyone = [room.localParticipant, ...room.remoteParticipants.values()];
    for (const p of everyone) {
      const cam = p.getTrackPublication(sources.camera);
      const mic = p.getTrackPublication(sources.microphone);
      tiles.push({
        playerId: p.identity,
        isLocal: p === room.localParticipant,
        video: p.isCameraEnabled ? (cam?.videoTrack ?? null) : null,
        audio: p.isMicrophoneEnabled ? (mic?.audioTrack ?? null) : null,
        cameraOn: p.isCameraEnabled,
        micOn: p.isMicrophoneEnabled,
      });
    }
  }
  const local = tiles.find((t) => t.isLocal);

  return {
    status,
    deviceError,
    tiles,
    cameraOn: local?.cameraOn ?? false,
    micOn: local?.micOn ?? false,
    join,
    leave,
    toggle,
  };
}

export type MediaState = ReturnType<typeof useMedia>;
