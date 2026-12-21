import { useEffect, useRef } from "react";
import type { Track } from "livekit-client";
import { Mic, MicOff, PhoneOff, Video, VideoOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { MediaState, MediaTile } from "@/hooks/use-media";
import type { Mode, PlayerRow } from "@/lib/game";
import { cn } from "@/lib/utils";

function useAttach(track: Track | null, ref: React.RefObject<HTMLMediaElement | null>) {
  useEffect(() => {
    const element = ref.current;
    if (!track || !element) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track, ref]);
}

function Tile({ tile, name }: { tile: MediaTile; name: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  useAttach(tile.video, videoRef);
  useAttach(tile.isLocal ? null : tile.audio, audioRef);
  return (
    <div className="relative aspect-[4/3] overflow-hidden rounded-md bg-secondary">
      {tile.video ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={cn("h-full w-full object-cover", tile.isLocal && "-scale-x-100")}
        />
      ) : (
        <div className="flex h-full items-center justify-center font-serif text-3xl text-muted-foreground">
          {name.slice(0, 1).toUpperCase()}
        </div>
      )}
      {tile.isLocal ? null : <audio ref={audioRef} autoPlay />}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-ink/60 px-2 py-1 text-xs text-ivory">
        <span className="truncate">{tile.isLocal ? `${name} (you)` : name}</span>
        {tile.micOn ? <Mic className="size-3 shrink-0" /> : <MicOff className="size-3 shrink-0 opacity-70" />}
      </div>
    </div>
  );
}

/** Camera and voice. Nothing turns on until the participant presses a button. */
export function MediaPanel({
  mode,
  media,
  players,
}: {
  mode: Mode;
  media: MediaState;
  players: PlayerRow[];
}) {
  if (mode === "chat") return null;
  const isCall = mode === "call";
  const connected = media.status === "connected" || media.status === "reconnecting";

  return (
    <section className="rounded-lg border border-border bg-card p-3" aria-label="Video">
      <div className="flex items-center justify-between gap-3">
        <h2 className="eyebrow font-sans">{isCall ? "Call" : "Camera"}</h2>
        <span className="text-xs text-muted-foreground">
          {media.status === "connected"
            ? "Connected"
            : media.status === "reconnecting"
              ? "Reconnecting…"
              : media.status === "connecting"
                ? "Connecting…"
                : "Not joined"}
        </span>
      </div>

      {media.status === "unconfigured" ? (
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Video isn't set up for this app yet. The game and the chat work as usual.
        </p>
      ) : connected ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {media.tiles.map((tile) => (
              <Tile
                key={tile.playerId}
                tile={tile}
                name={players.find((p) => p.id === tile.playerId)?.display_name ?? "Guest"}
              />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant={media.cameraOn ? "secondary" : "outline"}
              className="h-11 flex-1"
              onClick={() => void media.toggle("camera")}
              aria-pressed={media.cameraOn}
            >
              {media.cameraOn ? <Video /> : <VideoOff />}
              {media.cameraOn ? "Camera on" : "Camera off"}
            </Button>
            <Button
              variant={media.micOn ? "secondary" : "outline"}
              className="h-11 flex-1"
              onClick={() => void media.toggle("mic")}
              aria-pressed={media.micOn}
            >
              {media.micOn ? <Mic /> : <MicOff />}
              {media.micOn ? "Mic on" : "Mic off"}
            </Button>
            <Button
              variant="outline"
              size="icon-lg"
              className="size-11"
              onClick={media.leave}
              aria-label={isCall ? "Leave the call" : "Leave video"}
            >
              <PhoneOff />
            </Button>
          </div>
        </>
      ) : (
        <div className="mt-3">
          <p className="text-sm leading-relaxed text-muted-foreground">
            {isCall
              ? "Your browser will ask for your camera and microphone. You can switch either off at any moment."
              : "Your browser will ask for your camera. Your microphone stays off unless you turn it on."}{" "}
            Nothing is recorded.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              className="h-11 flex-1"
              disabled={media.status === "connecting"}
              onClick={() => void media.join({ camera: true, mic: isCall })}
            >
              <Video />
              {isCall ? "Join with camera and mic" : "Turn on my camera"}
            </Button>
            <Button
              variant="outline"
              className="h-11 flex-1"
              disabled={media.status === "connecting"}
              onClick={() => void media.join({ camera: false, mic: false })}
            >
              Join with both off
            </Button>
          </div>
          {media.status === "error" ? (
            <p className="mt-3 text-sm text-destructive" role="alert">
              We couldn't connect the video. Please try again.
            </p>
          ) : null}
        </div>
      )}
      {media.deviceError ? (
        <p className="mt-3 text-sm text-destructive" role="alert">
          {media.deviceError}
        </p>
      ) : null}
    </section>
  );
}
