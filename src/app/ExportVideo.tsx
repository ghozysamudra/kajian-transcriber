import { Banner, Button, Dialog, Input, Meter, Tabs } from "@cloudflare/kumo";
import { WarningIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { type ExportResolution, outputDimensions, parseClock, resolutionsFor } from "../export/draw.ts";
import { clock } from "../export/plain.ts";
import type { SaveFileHandleLike, VideoExportProgress, VideoExportQuality } from "../export/video.ts";
import { activeTrackOf, subtitlesOf, useActiveTrack } from "../state/cues.ts";
import { clipsOf, heardOf, lengthOf } from "../state/cut.ts";
import { subtitlesReady } from "../state/quran.ts";
import { files } from "../state/files.ts";
import { currentTime } from "../state/playback.ts";
import { framePicture, layersOf, sceneOf } from "../state/scene.ts";
import { currentFile, session, useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { versesTimed } from "../state/timing.ts";
import { Relink } from "./Relink.tsx";
import { t, useT } from "./i18n.ts";
import { minutes, Row, showError, toasts } from "./parts.tsx";

interface SavePickerWindow {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: { description?: string; accept: Record<string, string[]> }[];
  }) => Promise<SaveFileHandleLike>;
}

const safeName = (name: string, suffix = "") => `${name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "video"}${suffix}.mp4`;

/** As much as 20 minutes of 1080p: more than that may be too much to hold in memory (pixels × s). */
const HEAVY = 1920 * 1080 * 1200;

const cancelled = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));

/** Dialog for burning the styled subtitles into an MP4 video locally in the browser. */
export function ExportVideoDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const project = useSession((s) => s.project);
  const track = useActiveTrack();
  const loaded = useStore(files, (s) => s.loaded);
  const hasSource = useSession((s) => s.source !== null);
  const transcribing = useSession((s) => s.progress !== null && !s.progress.again);
  const m = useT();

  const [resolution, setResolution] = useState<ExportResolution>("original");
  const [quality, setQuality] = useState<VideoExportQuality>("high");
  const [fpsCap, setFpsCap] = useState<"original" | "30">("original");
  const [mode, setMode] = useState<"full" | "clip">("full");
  const [fromText, setFromText] = useState("0:00");
  const [toText, setToText] = useState("1:00");
  const [progress, setProgress] = useState<VideoExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tooLarge, setTooLarge] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const duration = project ? lengthOf(project) : 0;
  const picture = project ? framePicture(project) : undefined;
  const shape = project?.shape ?? "16:9";
  const layers = project ? layersOf(project).filter(({ hidden }) => !hidden) : [];
  const moves = layers.some(({ kind }) => kind === "recording" || kind === "video");
  const missing = layers.filter(({ file }) => file && loaded[file] === null).map(({ name }) => `“${name}”`);
  const busy = progress !== null;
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
    setResolution(picture ? "original" : "1080p");
    const at = Math.floor(currentTime());
    const start = at > 0 && at < duration - 2 ? at : 0;
    setFromText(clock(start));
    setToText(clock(Math.min(duration, start + 60)));
  }, [open, picture, duration]);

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

  if (!project) return null;

  const parsedFrom = mode === "clip" ? parseClock(fromText) : 0;
  const parsedTo = mode === "clip" ? parseClock(toText) : duration;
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

  const start = async () => {
    const file = currentFile();
    const { project: latest } = session.get();
    if (!file || !latest || rangeError) return;
    setError(null);

    const activeTrack = activeTrackOf(latest);
    const filename = safeName(latest.name, activeTrack === "original" ? "" : `.${activeTrack}`);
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
        style: latest.style,
        picture: framePicture(latest),
        shape: latest.shape,
        scene: sceneOf(latest),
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
      if (blob) {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      }
      toasts.add({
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
    progress?.phase === "layout" ? m.videoPreparingSubtitles : m.videoExportingPct(Math.floor((progress?.done ?? 0) * 100));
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
      <Dialog size="sm" className="p-6">
        <Dialog.Title className="text-lg font-semibold">{m.videoExportTitle}</Dialog.Title>
        <Dialog.Description className="mt-1 text-sm text-kumo-subtle">{m.videoExportDesc}</Dialog.Description>

        {!supported ? (
          <div className="mt-4">
            <Banner
              variant="error"
              icon={<WarningIcon weight="fill" />}
              title={m.videoUnsupportedTitle}
              description={m.videoUnsupportedDesc}
            />
          </div>
        ) : !hasSource ? (
          <div className="mt-4 flex flex-col items-start gap-3 rounded-lg bg-kumo-tint p-4 text-sm text-kumo-subtle">
            <Relink note={m.videoChooseAgainNote} className="text-pretty" />
          </div>
        ) : busy ? (
          <div className="mt-5 flex flex-col gap-3">
            <Meter label={progressLabel} value={(progress?.done ?? 0) * 100} max={100} customValue={progressDetail} />
            <p className="text-xs text-kumo-subtle">{m.videoKeepTabOpen(frame.width, frame.height)}</p>
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-4">
            {track !== "original" && (
              <p className="rounded-md bg-kumo-tint px-3 py-2 text-xs text-kumo-strong">
                {m.exportingTrackNote(m.translatedTrackBadge(m.langs[track]))}
              </p>
            )}
            {transcribing && (
              <p className="rounded-md bg-kumo-tint px-3 py-2 text-xs text-kumo-subtle">{m.videoTranscribingNote(clock(heardOf(project)))}</p>
            )}

            {missing.length > 0 && <p className="rounded-md bg-kumo-tint px-3 py-2 text-xs text-kumo-strong">{m.videoWithoutLayers(missing.join(", "))}</p>}

            <Row label={m.rangeLabel}>
              <Tabs
                size="sm"
                aria-label={m.rangeAria}
                tabs={[
                  { value: "full", label: m.rangeFull },
                  { value: "clip", label: m.rangeClip },
                ]}
                value={mode}
                onValueChange={(value) => setMode(value as "full" | "clip")}
              />
            </Row>

            {mode === "clip" && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-kumo-subtle">
                    {m.fromLabel}
                    <Input size="sm" value={fromText} onChange={(e) => setFromText(e.target.value)} placeholder="0:00" />
                  </label>
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-kumo-subtle">
                    {m.toLabel}
                    <Input size="sm" value={toText} onChange={(e) => setToText(e.target.value)} placeholder={clock(duration)} />
                  </label>
                </div>
                {rangeError && <p className="text-xs text-kumo-danger">{rangeError}</p>}
              </div>
            )}

            {sizes.length > 1 && (
              <Row label={m.sizeLabel}>
                <Tabs
                  size="sm"
                  aria-label={m.resSizeAria}
                  tabs={sizes.map((value) => ({ value, label: value === "original" ? m.resOriginal : value === "2160p" ? "4K" : value }))}
                  value={effectiveRes}
                  onValueChange={(value) => setResolution(value as ExportResolution)}
                />
              </Row>
            )}

            {moves && (
              <Row label={m.fpsLabel}>
                <Tabs
                  size="sm"
                  aria-label={m.fpsAria}
                  tabs={[
                    { value: "original", label: m.fpsOriginal },
                    { value: "30", label: m.fps30 },
                  ]}
                  value={fpsCap}
                  onValueChange={(value) => setFpsCap(value as "original" | "30")}
                />
              </Row>
            )}

            <Row label={m.qualityLabel}>
              <Tabs
                size="sm"
                aria-label={m.qualityAria}
                tabs={[
                  { value: "medium", label: m.qualityStandard },
                  { value: "high", label: m.qualityHigh },
                ]}
                value={quality}
                onValueChange={(value) => setQuality(value as VideoExportQuality)}
              />
            </Row>

            <p className="text-xs tabular-nums text-kumo-subtle">
              {m.videoOutputSummary(frame.width, frame.height, clock(clipLength), picture ? undefined : shape)}
            </p>

            {picture && frame.width > picture.width * 1.05 && <p className="text-xs text-kumo-subtle">{m.videoEnlarged}</p>}
            {!canStream && clipLength * frame.width * frame.height > HEAVY && <p className="text-xs text-kumo-subtle">{m.videoMemoryWarning}</p>}
            {tooLarge && <p className="text-xs text-kumo-danger">{m.videoTooLarge}</p>}

            {error && <p className="text-xs text-kumo-danger">{error}</p>}
          </div>
        )}

        <div className="mt-6 flex justify-end gap-2">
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
