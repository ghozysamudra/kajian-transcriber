import { Banner, Button, Dialog, Input, Meter } from "@cloudflare/kumo";
import { useEffect, useId, useRef, useState } from "react";
import { bitrateOf, largestSize, roomInMemory, type VideoExportQuality } from "../export/bitrate.ts";
import { type ExportResolution, outputDimensions, parseClock, resolutionsFor, usualResolution } from "../export/draw.ts";
import { clock } from "../export/plain.ts";
import type { SaveFileHandleLike, VideoExportProgress } from "../export/video.ts";
import { styleOf, subtitlesOf } from "../state/cues.ts";
import { clipsOf, heardOf, lengthOf } from "../state/cut.ts";
import { subtitlesReady } from "../state/quran.ts";
import { files } from "../state/files.ts";
import { currentTime } from "../state/playback.ts";
import { framePicture, layersOf, sceneOf } from "../state/scene.ts";
import { currentFile, session, useSession } from "../state/session.ts";
import { createStore, useStore } from "../state/store.ts";
import { versesTimed } from "../state/timing.ts";
import { Relink } from "./Relink.tsx";
import { download, fileNameOf } from "./download.ts";
import { t, useT } from "./i18n.ts";
import { WarningIcon } from "./icons.tsx";
import { aboutSize, minutes, Row, Segments, showError, toasts } from "./parts.tsx";
import { suffixOf, useExportedTracks } from "./tracks.ts";

interface SavePickerWindow {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: { description?: string; accept: Record<string, string[]> }[];
  }) => Promise<SaveFileHandleLike>;
}

const cancelled = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));

/** How much of a video is saved, in percent. */
export const saving = createStore<{ percent: number | null }>({ percent: null });

/** Dialog for burning the styled subtitles into an MP4 video locally in the browser. */
export function ExportVideoDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const project = useSession((s) => s.project);
  const tracks = useExportedTracks();
  const loaded = useStore(files, (s) => s.loaded);
  const hasSource = useSession((s) => s.source !== null);
  const transcribing = useSession((s) => s.progress !== null && !s.progress.again);
  const m = useT();
  const rangeErrorId = useId();

  const [resolution, setResolution] = useState<ExportResolution>("original");
  const [quality, setQuality] = useState<VideoExportQuality>("high");
  const [fpsCap, setFpsCap] = useState<"original" | "30">("original");
  const [mode, setMode] = useState<"full" | "clip">("full");
  const [fromText, setFromText] = useState("0:00");
  const [toText, setToText] = useState("1:00");
  const [progress, setProgress] = useState<VideoExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tooLarge, setTooLarge] = useState(false);
  /** How many pictures a second the recording has. */
  const [rate, setRate] = useState(30);
  const controller = useRef<AbortController | null>(null);

  const duration = project ? lengthOf(project) : 0;
  const picture = project ? framePicture(project) : undefined;
  const shape = project?.shape ?? "16:9";
  const layers = project ? layersOf(project).filter(({ hidden }) => !hidden) : [];
  const moves = layers.some(({ kind }) => kind === "recording" || kind === "video");
  const missing = layers.filter(({ file }) => file && loaded[file] === null).map(({ name }) => `“${name}”`);
  const busy = progress !== null;
  const percent = progress && (progress.phase === "encode" ? Math.floor(progress.done * 100) : 0);
  const supported = typeof VideoEncoder !== "undefined";
  const canStream = typeof (window as unknown as SavePickerWindow).showSaveFilePicker === "function";
  const sizes = resolutionsFor(picture, shape);
  const effectiveRes = sizes.includes(resolution) ? resolution : sizes[0];
  const frame = outputDimensions(picture, shape, effectiveRes);

  // Reset per-open defaults when the dialog opens.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setMode("full");
    setFpsCap("original");
    setResolution(usualResolution(picture, shape));
    const at = Math.floor(currentTime());
    const start = at > 0 && at < duration - 2 ? at : 0;
    setFromText(clock(start));
    setToText(clock(Math.min(duration, start + 60)));
  }, [open, picture, shape, duration]);

  useEffect(() => {
    const file = open && hasSource ? currentFile() : null;
    if (!file) return;
    let isCurrent = true;
    const look = async () => {
      const { rateIn } = await import("../export/video.ts");
      const found = await rateIn(file);
      if (isCurrent) setRate(found);
    };
    // It's only to say how large the file will be.
    look().catch(() => {});
    return () => {
      isCurrent = false;
    };
  }, [open, hasSource]);

  // Not every browser and computer can encode 4K. That is said before a place for the file is chosen.
  useEffect(() => {
    setTooLarge(false);
    if (!open || !supported) return;
    let isCurrent = true;
    const check = async () => {
      const { canEncode } = await import("../export/video.ts");
      const can = await canEncode(frame, quality);
      if (isCurrent) setTooLarge(!can);
    };
    // If this fails, so does the export, and says why.
    check().catch(() => {});
    return () => {
      isCurrent = false;
    };
  }, [open, supported, frame.width, frame.height, quality]);

  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [busy]);

  useEffect(() => {
    saving.set({ percent });
    return () => saving.set({ percent: null });
  }, [percent]);

  if (!project) return null;

  const parsedFrom = mode === "clip" ? parseClock(fromText) : 0;
  const parsedTo = mode === "clip" ? parseClock(toText) : duration;
  const fromInvalid =
    mode === "clip" &&
    (parsedFrom === null || parsedFrom >= duration || (parsedTo !== null && parsedTo <= parsedFrom + 0.1));
  const toInvalid =
    mode === "clip" &&
    (parsedTo === null || (parsedFrom !== null && parsedFrom < duration && parsedTo <= parsedFrom + 0.1));
  const rangeError =
    mode === "clip"
      ? parsedFrom === null || parsedTo === null
        ? m.rangeFormatError
        : parsedFrom >= duration
          ? m.rangeStartPastEnd
          : parsedTo <= parsedFrom + 0.1
            ? m.rangeEndBeforeStart
            : null
      : null;
  const clipLength =
    parsedFrom !== null && parsedTo !== null ? Math.max(0, Math.min(duration, parsedTo) - Math.max(0, parsedFrom)) : duration;

  // Where nothing moves, a video is small whatever it may take.
  const pace = fpsCap === "30" ? Math.min(30, rate) : rate;
  const room = roomInMemory();
  const wanted = bitrateOf(frame, quality, pace);
  const bitrate = canStream || clipLength <= 0 ? wanted : bitrateOf(frame, quality, pace, { room, seconds: clipLength });
  const size = moves ? largestSize(bitrate, clipLength) : 0;
  const isHeavy = !canStream && size > 0.75 * room;

  const start = async () => {
    const file = currentFile();
    const { project: latest } = session.get();
    if (!file || !latest || rangeError) return;
    setError(null);

    const filename = fileNameOf(latest.name, `${suffixOf(latest)}.mp4`, "video");
    let fileHandle: SaveFileHandleLike | undefined;
    const picker = (window as unknown as SavePickerWindow).showSaveFilePicker;
    if (picker) {
      try {
        fileHandle = await picker({
          suggestedName: filename,
          types: [{ description: "MP4 video", accept: { "video/mp4": [".mp4"] } }],
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        // If the picker failed for another reason, fall back to in-memory Blob download.
      }
    }

    const abort = new AbortController();
    controller.current = abort;
    setProgress({ phase: "layout", done: 0 });
    try {
      await Promise.race([versesTimed().then(subtitlesReady), cancelled(abort.signal)]);
      const { project: ready } = session.get();
      if (ready?.id !== latest.id) return;
      const { words, cues } = subtitlesOf(ready);
      const { exportVideo } = await import("../export/video.ts");
      const blob = await exportVideo({
        file,
        words,
        cues,
        style: styleOf(ready, latest.style),
        picture: framePicture(latest),
        shape: latest.shape,
        scene: sceneOf(latest),
        effect: latest.effect,
        clips: clipsOf(latest),
        duration: lengthOf(latest),
        resolution: effectiveRes,
        quality,
        maxFrameRate: moves && fpsCap === "30" ? 30 : undefined,
        range: mode === "clip" && parsedFrom !== null && parsedTo !== null ? { from: parsedFrom, to: parsedTo } : undefined,
        fileHandle,
        signal: abort.signal,
        onProgress: setProgress,
      });
      if (blob) download(blob, filename);
      toasts.add({
        variant: "success",
        title: t().savedFile(filename),
        description: `${frame.width} × ${frame.height}, ${clock(clipLength)}`,
      });
      onOpenChange(false);
    } catch (err) {
      if (abort.signal.aborted) return;
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      showError(t().videoExportFailedTitle, err);
    } finally {
      controller.current = null;
      setProgress(null);
    }
  };

  const cancel = () => {
    controller.current?.abort();
  };

  const progressLabel =
    progress?.phase === "layout" ? m.videoPreparingSubtitles : m.videoExportingPct(percent ?? 0);
  const progressDetail =
    progress?.phase === "encode"
      ? progress.left !== undefined
        ? m.statusLeft(minutes(progress.left))
        : m.videoDurationDetail(clock(clipLength))
      : "";

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <Dialog size="sm" className="flex max-h-[90dvh] flex-col overflow-hidden p-0">
        <div className="shrink-0 px-6 pt-6 pb-3">
          <Dialog.Title className="text-lg font-semibold">{m.videoExportTitle}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-kumo-subtle">{m.videoExportDesc}</Dialog.Description>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-2">
          {!supported ? (
            <Banner
              variant="error"
              icon={<WarningIcon filled />}
              title={m.videoUnsupportedTitle}
              description={m.videoUnsupportedDesc}
            />
          ) : !hasSource ? (
            <div className="flex flex-col items-start gap-3 rounded-lg bg-kumo-tint p-4 text-sm text-kumo-subtle">
              <Relink note={m.videoChooseAgainNote} className="text-pretty" />
            </div>
          ) : busy ? (
            <div className="flex flex-col gap-3 py-1">
              <Meter label={progressLabel} value={(progress?.done ?? 0) * 100} max={100} customValue={progressDetail} />
              <p className="text-xs text-kumo-subtle">{m.videoKeepTabOpen(frame.width, frame.height)}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {tracks && <p className="rounded-md bg-kumo-tint px-3 py-2 text-xs text-kumo-strong">{tracks}</p>}
              {transcribing && (
                <p className="rounded-md bg-kumo-tint px-3 py-2 text-xs text-kumo-subtle">{m.videoTranscribingNote(clock(heardOf(project)))}</p>
              )}

              {missing.length > 0 && <p className="rounded-md bg-kumo-tint px-3 py-2 text-xs text-kumo-strong">{m.videoWithoutLayers(missing.join(", "))}</p>}

              <Row label={m.rangeLabel}>
                <Segments
                  label={m.rangeAria}
                  options={[
                    ["full", m.rangeFull],
                    ["clip", m.rangeClip],
                  ]}
                  value={mode}
                  onChange={setMode}
                />
              </Row>

              {mode === "clip" && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2">
                    <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-kumo-subtle">
                      {m.fromLabel}
                      <Input
                        size="sm"
                        aria-label={m.fromLabel}
                        aria-invalid={fromInvalid || undefined}
                        aria-describedby={fromInvalid && rangeError ? rangeErrorId : undefined}
                        className={fromInvalid ? "ring-kumo-danger focus-visible:outline-kumo-danger" : undefined}
                        value={fromText}
                        onChange={(e) => setFromText(e.target.value)}
                        placeholder="0:00"
                      />
                    </label>
                    <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-kumo-subtle">
                      {m.toLabel}
                      <Input
                        size="sm"
                        aria-label={m.toLabel}
                        aria-invalid={toInvalid || undefined}
                        aria-describedby={toInvalid && rangeError ? rangeErrorId : undefined}
                        className={toInvalid ? "ring-kumo-danger focus-visible:outline-kumo-danger" : undefined}
                        value={toText}
                        onChange={(e) => setToText(e.target.value)}
                        placeholder={clock(duration)}
                      />
                    </label>
                  </div>
                  {rangeError && (
                    <p id={rangeErrorId} role="alert" className="text-xs text-kumo-danger">
                      {rangeError}
                    </p>
                  )}
                </div>
              )}

              {sizes.length > 1 && (
                <Row label={m.sizeLabel}>
                  <Segments
                    label={m.resSizeAria}
                    options={sizes.map((size) => [size, size === "original" ? m.resOriginal : size === "2160p" ? "4K" : size])}
                    value={effectiveRes}
                    onChange={setResolution}
                  />
                </Row>
              )}

              {moves && (
                <Row label={m.fpsLabel}>
                  <Segments
                    label={m.fpsAria}
                    options={[
                      ["original", m.fpsOriginal],
                      ["30", m.fps30],
                    ]}
                    value={fpsCap}
                    onChange={setFpsCap}
                  />
                </Row>
              )}

              <Row label={m.qualityLabel}>
                <Segments
                  label={m.qualityAria}
                  options={[
                    ["medium", m.qualityStandard],
                    ["high", m.qualityHigh],
                  ]}
                  value={quality}
                  onChange={setQuality}
                />
              </Row>

              <p className="text-xs tabular-nums text-kumo-subtle">
                {m.videoOutputSummary(frame.width, frame.height, clock(clipLength), picture ? undefined : shape, size > 0 ? aboutSize(size) : undefined)}
              </p>

              {picture && frame.width > picture.width * 1.05 && <p className="text-xs text-kumo-subtle">{m.videoEnlarged}</p>}
              {isHeavy && <p className="text-xs text-kumo-subtle">{m.videoMemoryWarning(bitrate < wanted)}</p>}
              {tooLarge && (
                <p role="alert" className="text-xs text-kumo-danger">
                  {m.videoTooLarge}
                </p>
              )}

              {error && (
                <p role="alert" className="text-xs text-kumo-danger">
                  {error}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 justify-end gap-2 border-t border-kumo-hairline px-6 py-4">
          {busy ? (
            <Button variant="secondary" onClick={cancel}>
              {m.cancelExport}
            </Button>
          ) : (
            <>
              <Dialog.Close render={<Button variant="secondary">{m.close}</Button>} />
              {supported && hasSource && (
                <Button variant="primary" disabled={rangeError !== null || tooLarge} onClick={() => void start()}>
                  {m.exportMp4}
                </Button>
              )}
            </>
          )}
        </div>
      </Dialog>
    </Dialog.Root>
  );
}
