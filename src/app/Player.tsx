import { Button, Loader, Select } from "@cloudflare/kumo";
import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  FileVideoIcon,
  PauseIcon,
  PlayIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SpeakerHighIcon,
  SpeakerSlashIcon,
} from "@phosphor-icons/react";
import { type CSSProperties, useEffect, useState } from "react";
import { clock } from "../export/plain.ts";
import { cueAt } from "../pipeline/cues.ts";
import { useSubtitles } from "../state/cues.ts";
import type { FrameShape } from "../state/library.ts";
import { attach, attachSound, currentTime, seek, setMuted, setRate, togglePlay, usePlayback, useTime } from "../state/playback.ts";
import { decodeSound, useSession } from "../state/session.ts";
import { STYLE_DEFAULTS } from "../style/style.ts";
import { Overlay } from "./Overlay.tsx";
import { chooseAgain } from "./actions.ts";
import { IconButton } from "./parts.tsx";

export const SHAPES: Record<FrameShape, [number, number]> = { "16:9": [16, 9], "9:16": [9, 16], "1:1": [1, 1] };

/** The picture, or a frame of the chosen shape for sound alone, with the subtitles on it. */
export function Stage() {
  const source = useSession((s) => s.source);
  const picture = useSession((s) => s.project?.picture);
  const shape = useSession((s) => s.project?.shape ?? "16:9");
  const style = useSession((s) => s.project?.style ?? STYLE_DEFAULTS);
  const sound = useSession((s) => s.sound);
  const { failed, silent } = usePlayback((s) => s);
  const unusable = useSession((s) => s.error?.final ?? false);
  const [width, height] = picture ? [picture.width, picture.height] : SHAPES[shape];

  return (
    <div className="stage shrink-0" style={{ "--ratio": width / height } as CSSProperties}>
      <div className="frame rounded-lg">
        {source && !failed && picture ? <video key={source} ref={attach} src={source} playsInline preload="auto" onClick={togglePlay} /> : null}
        {source && !failed && !picture ? <audio key={source} ref={attach} src={source} preload="auto" /> : null}
        {sound ? <audio key={sound} ref={failed ? attach : attachSound} src={sound} preload="auto" /> : null}
        {(failed || silent) && !unusable ? <OwnSound /> : null}
        {!source && <ChooseAgain />}
        <Overlay style={style} />
      </div>
    </div>
  );
}

/** The browser cannot play this file, or not its sound, but the app could read it. */
function OwnSound() {
  const busy = useSession((s) => s.progress !== null);
  const ready = useSession((s) => s.sound !== null);
  const picture = useSession((s) => Boolean(s.project?.picture));
  const failed = usePlayback((s) => s.failed);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!busy) decodeSound().catch(() => setGaveUp(true));
  }, [busy]);
  if (ready && !(failed && picture)) return null;

  const problem = !failed ? "This browser does not know the sound format of this video." : picture ? "This browser cannot show this kind of video." : "This browser cannot play this file.";
  const next = ready ? "You hear its sound only." : gaveUp ? "The transcript and subtitles still work." : busy ? "Its sound can be played when the transcript is ready." : "Preparing its sound…";
  return (
    <p className="absolute inset-x-0 top-0 flex items-center gap-2 bg-black/60 p-3 text-sm text-pretty text-white/80">
      {!ready && !gaveUp && !busy && <Loader size={14} />}
      {problem} {next}
    </p>
  );
}

/** A saved transcript is there, its recording is not: the app keeps no copies of recordings. */
function ChooseAgain() {
  return (
    <div className="absolute inset-0 grid place-content-center justify-items-center gap-3 p-6 text-center text-sm text-white/80">
      <p className="max-w-72 text-pretty">Recordings are not copied into the browser. Choose the file again to play it.</p>
      <Button size="sm" icon={FileVideoIcon} onClick={chooseAgain}>
        Choose recording
      </Button>
    </div>
  );
}

const RATES = { "0.75": "0.75×", "1": "1×", "1.25": "1.25×", "1.5": "1.5×", "2": "2×" };

export function Transport() {
  const { playing, muted, rate } = usePlayback((s) => s);
  const duration = useSession((s) => s.project?.duration ?? 0);
  const sound = useSession((s) => s.sound !== null);
  const failed = usePlayback((s) => s.failed);
  const playable = useSession((s) => s.source !== null) && (!failed || sound);
  const { cues } = useSubtitles();
  const jump = (by: 1 | -1) => {
    const time = currentTime();
    const at = cueAt(cues, time, true);
    // Back first goes to the start of the current subtitle, like in music players.
    const next = by === 1 ? at + 1 : at >= 0 && time - cues[at].start > 0.8 ? at : at - 1;
    if (cues[next]) seek(cues[next].start);
  };

  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-1">
        <IconButton label="Back 5 seconds" icon={ArrowCounterClockwiseIcon} disabled={!playable} onClick={() => seek(currentTime() - 5)} />
        <span className="max-sm:hidden">
          <IconButton label="Previous subtitle" icon={SkipBackIcon} disabled={cues.length === 0} onClick={() => jump(-1)} />
        </span>
        <Button
          variant="primary"
          shape="circle"
          size="lg"
          icon={playing ? <PauseIcon weight="fill" /> : <PlayIcon weight="fill" />}
          aria-label={playing ? "Pause" : "Play"}
          disabled={!playable}
          onClick={togglePlay}
        />
        <span className="max-sm:hidden">
          <IconButton label="Next subtitle" icon={SkipForwardIcon} disabled={cues.length === 0} onClick={() => jump(1)} />
        </span>
        <IconButton label="Forward 5 seconds" icon={ArrowClockwiseIcon} disabled={!playable} onClick={() => seek(currentTime() + 5)} />
        <span className="ps-2 text-sm tabular-nums text-kumo-subtle">
          <Clock /> / {clock(duration)}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Select aria-label="Speed" size="sm" items={RATES} value={String(rate)} onValueChange={(value) => setRate(Number(value))} />
        <IconButton label={muted ? "Sound on" : "Mute"} icon={muted ? SpeakerSlashIcon : SpeakerHighIcon} disabled={!playable} onClick={() => setMuted(!muted)} />
      </div>
    </div>
  );
}

function Clock() {
  return <span className="text-kumo-default">{clock(useTime(Math.floor))}</span>;
}
