import { Button, cn, Loader, Select } from "@cloudflare/kumo";
import { type CSSProperties, useEffect, useState } from "react";
import { clock } from "../export/plain.ts";
import { cueAt } from "../pipeline/cues.ts";
import { styleOf, useSubtitles } from "../state/cues.ts";
import { cssOf, PLAIN } from "../scene/background.ts";
import { lengthOf } from "../state/cut.ts";
import { attach, attachSound, currentTime, seek, setMuted, setRate, togglePlay, usePlayback, useTime } from "../state/playback.ts";
import { ratioOf, RECORDING } from "../state/scene.ts";
import { decodeSound, useSession } from "../state/session.ts";
import { useTiming, versesTimed } from "../state/timing.ts";
import { STYLE_DEFAULTS, type SubtitleStyle } from "../style/style.ts";
import { BACKDROP, choose } from "./arranged.ts";
import { useRowCount } from "./bars.ts";
import { DropArea } from "./DropArea.tsx";
import { Added, Grips, lookOf, useLayers, useLoadedVideos, useSeen } from "./Layers.tsx";
import { Overlay } from "./Overlay.tsx";
import { Relink } from "./Relink.tsx";
import { t, useT } from "./i18n.ts";
import { Back5Icon, Forward5Icon, IconSwap, PauseIcon, PlayIcon, ScissorsIcon, SkipNextIcon, SkipPreviousIcon, VolumeIcon, VolumeOffIcon } from "./icons.tsx";
import { IconButton, toasts } from "./parts.tsx";

interface StageProps {
  /** Whether the layers can be changed on the picture, as their settings are open. */
  arranging: boolean;
  onArrange: () => void;
}

/** The frame: a background, on it the picture of the recording and what was added to it, and the subtitles in front. */
export function Stage({ arranging, onArrange }: StageProps) {
  const source = useSession((s) => s.source);
  const picture = useSession((s) => Boolean(s.project?.picture));
  const ratio = useSession((s) => (s.project ? ratioOf(s.project) : 16 / 9));
  const background = useSession((s) => s.project?.background ?? PLAIN);
  const style = useSession((s) => (s.project ? styleOf(s.project) : STYLE_DEFAULTS));
  const sound = useSession((s) => s.sound);
  const { failed, silent } = usePlayback((s) => s);
  const unusable = useSession((s) => s.error?.final ?? false);
  const layers = useLayers();
  const rows = useRowCount();
  const loaded = useLoadedVideos(layers);
  /** What is in front is said by `z-index`, not here: a video that is moved in the page would start anew. */
  const added = layers.filter(({ id }) => id !== RECORDING).sort((a, b) => (a.id < b.id ? -1 : 1));

  return (
    <div className="stage shrink-0" style={{ "--ratio": ratio, "--rows": rows } as CSSProperties}>
      <div className="frame rounded-lg" style={{ background: cssOf(background) }}>
        <div className="layers" onClick={() => (arranging ? choose(BACKDROP) : togglePlay())}>
          {source && !failed && picture ? <Recording key={source} source={source} ratio={ratio} /> : null}
          {added.map((layer) => (
            <Added key={layer.id} layer={layer} order={layers.indexOf(layer)} ratio={ratio} isLoaded={loaded.has(layer.id)} />
          ))}
        </div>
        {source && !failed && !picture ? <audio key={source} ref={attach} src={source} preload="auto" /> : null}
        {sound && (failed || silent) ? <audio key={sound} ref={failed ? attach : attachSound} src={sound} preload="auto" /> : null}
        <Grips ratio={ratio} arranging={arranging} onArrange={onArrange}>
          <Overlay style={style} ratio={ratio} />
        </Grips>
        <div className="pointer-events-none absolute inset-x-0 top-0">
          {(failed || silent) && !unusable ? <OwnSound /> : null}
          <Timing />
        </div>
        {!source && <ChooseAgain place={chooseAgainPlace(style)} />}
        <DropArea onArrange={onArrange} />
      </div>
    </div>
  );
}

/** The picture of the recording. Also where it isn't seen it plays, since it has the sound. */
function Recording({ source, ratio }: { source: string; ratio: number }) {
  const layers = useLayers();
  const order = layers.findIndex(({ id }) => id === RECORDING);
  const seen = useSeen(layers[order]);
  return <video ref={attach} src={source} playsInline preload="auto" style={lookOf(layers[order], order, ratio, seen)} />;
}

/** The browser cannot play this file, or not its sound, but the app could read it. */
function OwnSound() {
  const busy = useSession((s) => s.progress !== null);
  const ready = useSession((s) => s.sound !== null);
  const picture = useSession((s) => Boolean(s.project?.picture));
  const failed = usePlayback((s) => s.failed);
  const [gaveUp, setGaveUp] = useState(false);
  const m = useT();
  useEffect(() => {
    if (!busy) decodeSound().catch(() => setGaveUp(true));
  }, [busy]);
  if (ready && !(failed && picture)) return null;

  const problem = !failed ? m.ownSoundNoAudioCodec : picture ? m.ownSoundNoVideo : m.ownSoundNoFile;
  const next = ready ? m.ownSoundOnlyAudio : gaveUp ? m.ownSoundStillWorks : busy ? m.ownSoundWaitTranscript : m.ownSoundPreparing;
  return (
    <p className="flex items-center gap-2 bg-black/60 p-3 text-sm text-pretty text-white/80">
      {!ready && !gaveUp && !busy && <Loader size={14} />}
      {problem} {next}
    </p>
  );
}

/** Verses are getting their times from the sound, which takes a while in long recitations. */
function Timing() {
  const progress = useTiming((s) => s.progress);
  const failed = useTiming((s) => s.failed);
  const m = useT();
  useEffect(() => {
    if (!failed) return;
    const { timingFailedTitle: title, timingFailedDesc: description, tryAgain } = t();
    toasts.add({ variant: "error", title, description, actions: [{ children: tryAgain, size: "sm", variant: "secondary", onClick: () => void versesTimed() }] });
  }, [failed]);
  return (
    <div role="status">
      {progress !== null && (
        <p className="flex items-center gap-2 bg-black/60 p-3 text-sm text-pretty text-white/80">
          <Loader size={14} />
          {m.timingVerses}
          <span className="ms-auto tabular-nums" aria-hidden>
            {Math.floor(progress * 100)}%
          </span>
        </p>
      )}
    </div>
  );
}

type PromptPlace = "top" | "upper" | "bottom";

/** Picks a vertical band for the relink card that stays clear of subtitles and detached references. */
function chooseAgainPlace({ y, versePlace, referencePlace }: SubtitleStyle): PromptPlace {
  const ys = [y, versePlace?.y, referencePlace?.y].filter((n): n is number => n !== undefined);
  const topBusy = ys.some((n) => n < 35);
  const bottomBusy = ys.some((n) => n > 65);
  if (!topBusy) return "top";
  if (!bottomBusy) return "bottom";
  return "upper";
}

/** A saved transcript is there, its recording is not: the app keeps no copies of recordings. */
function ChooseAgain({ place }: { place: PromptPlace }) {
  const m = useT();
  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-0 flex justify-center p-4 text-center text-sm text-white/80",
        place === "bottom" ? "items-end" : place === "upper" ? "items-start pt-16" : "items-start",
      )}
    >
      <div className="pointer-events-auto grid justify-items-center gap-3 rounded-lg bg-black/70 p-3">
        <Relink note={m.chooseAgainNote} className="max-w-72 text-pretty" />
      </div>
    </div>
  );
}

const RATES = { "0.75": "0.75×", "1": "1×", "1.25": "1.25×", "1.5": "1.5×", "2": "2×" };

/** `tools`: where there is little room, a button shows and hides what cuts the recording. */
export function Transport({ tools }: { tools?: { open: boolean; toggle: () => void } }) {
  const { playing, muted, rate } = usePlayback((s) => s);
  const duration = useSession((s) => (s.project ? lengthOf(s.project) : 0));
  const sound = useSession((s) => s.sound !== null);
  const failed = usePlayback((s) => s.failed);
  const playable = useSession((s) => s.source !== null) && (!failed || sound);
  const { cues } = useSubtitles();
  const m = useT();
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
        <IconButton label={m.back5s} keys={["←"]} icon={Back5Icon} disabled={!playable} onClick={() => seek(currentTime() - 5)} />
        <span className="max-sm:hidden">
          <IconButton label={m.prevSubtitle} icon={SkipPreviousIcon} disabled={cues.length === 0} onClick={() => jump(-1)} />
        </span>
        <Button
          variant="primary"
          shape="circle"
          size="lg"
          icon={playing ? <PauseIcon filled /> : <PlayIcon filled />}
          aria-label={playing ? m.pause : m.play}
          disabled={!playable}
          onClick={togglePlay}
        />
        <span className="max-sm:hidden">
          <IconButton label={m.nextSubtitle} icon={SkipNextIcon} disabled={cues.length === 0} onClick={() => jump(1)} />
        </span>
        <IconButton label={m.forward5s} keys={["→"]} icon={Forward5Icon} disabled={!playable} onClick={() => seek(currentTime() + 5)} />
        <span className="ps-2 text-sm whitespace-nowrap tabular-nums text-kumo-subtle">
          <Clock />
          <span className="max-[22.5rem]:sr-only"> / {clock(duration)}</span>
        </span>
      </div>
      <div className="flex items-center gap-2">
        {tools && <IconButton label={m.cutTools} icon={ScissorsIcon} variant={tools.open ? "secondary" : "ghost"} aria-expanded={tools.open} onClick={tools.toggle} />}
        <Select aria-label={m.speed} size="sm" items={RATES} value={String(rate)} onValueChange={(value) => setRate(Number(value))} />
        <IconButton label={muted ? m.soundOn : m.mute} icon={<IconSwap swapped={muted} from={<VolumeIcon />} to={<VolumeOffIcon />} />} disabled={!playable} onClick={() => setMuted(!muted)} />
      </div>
    </div>
  );
}

function Clock() {
  return <span className="text-kumo-default">{clock(useTime(Math.floor))}</span>;
}
