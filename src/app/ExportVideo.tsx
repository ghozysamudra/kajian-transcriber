import { Banner, Button, Dialog, Input, Meter, Tabs } from "@cloudflare/kumo";
import { FileVideoIcon, WarningIcon } from "@phosphor-icons/react";
import type { StreamTargetChunk } from "mediabunny";
import { useEffect, useRef, useState } from "react";
import { type ExportResolution, outputDimensions, parseClock } from "../export/draw.ts";
import { clock } from "../export/plain.ts";
import type { VideoExportProgress, VideoExportQuality } from "../export/video.ts";
import { subtitlesOf } from "../state/cues.ts";
import { currentTime } from "../state/playback.ts";
import { currentFile, session, useSession } from "../state/session.ts";
import { chooseAgain } from "./actions.ts";
import { minutes, Row, showError, toasts } from "./parts.tsx";

interface SavePickerWindow {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: { description?: string; accept: Record<string, string[]> }[];
  }) => Promise<{ createWritable: () => Promise<WritableStream<StreamTargetChunk> & { abort: () => Promise<void> }> }>;
}

const safeName = (name: string) => `${name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "video"}.mp4`;

/** Dialog for burning the styled subtitles into an MP4 video locally in the browser. */
export function ExportVideoDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const project = useSession((s) => s.project);
  const hasSource = useSession((s) => s.source !== null);
  const transcribing = useSession((s) => s.progress !== null);

  const [resolution, setResolution] = useState<ExportResolution>("original");
  const [quality, setQuality] = useState<VideoExportQuality>("high");
  const [mode, setMode] = useState<"full" | "clip">("full");
  const [fromText, setFromText] = useState("0:00");
  const [toText, setToText] = useState("1:00");
  const [progress, setProgress] = useState<VideoExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  const duration = project?.duration ?? 0;
  const picture = project?.picture;
  const shape = project?.shape ?? "16:9";
  const busy = progress !== null;
  const supported = typeof VideoEncoder !== "undefined";
  const canStream = typeof (window as unknown as SavePickerWindow).showSaveFilePicker === "function";

  // Reset per-open defaults when the dialog opens.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setMode("full");
    setResolution(picture ? "original" : "1080p");
    const at = Math.floor(currentTime());
    const start = at > 0 && at < duration - 2 ? at : 0;
    setFromText(clock(start));
    setToText(clock(Math.min(duration, start + 60)));
  }, [open, picture, duration]);

  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [busy]);

  if (!project) return null;

  const shorter = picture ? Math.min(picture.width, picture.height) : 1080;
  const resTabs: { value: ExportResolution; label: string }[] = picture
    ? [
        { value: "original", label: "Original" },
        ...(shorter > 1080 ? [{ value: "1080p" as const, label: "1080p" }] : []),
        ...(shorter > 720 ? [{ value: "720p" as const, label: "720p" }] : []),
      ]
    : [
        { value: "1080p", label: "1080p" },
        { value: "720p", label: "720p" },
      ];
  const effectiveRes = resTabs.some((t) => t.value === resolution) ? resolution : resTabs[0].value;
  const frame = outputDimensions(picture, shape, effectiveRes);

  const parsedFrom = mode === "clip" ? parseClock(fromText) : 0;
  const parsedTo = mode === "clip" ? parseClock(toText) : duration;
  const rangeError =
    mode === "clip"
      ? parsedFrom === null || parsedTo === null
        ? "Use mm:ss or h:mm:ss times."
        : parsedFrom >= duration
          ? "Start time is past the end of the recording."
          : parsedTo <= parsedFrom + 0.1
            ? "End time must be after start time."
            : null
      : null;
  const clipLength =
    parsedFrom !== null && parsedTo !== null ? Math.max(0, Math.min(duration, parsedTo) - Math.max(0, parsedFrom)) : duration;

  const start = async () => {
    const file = currentFile();
    const { project: latest } = session.get();
    if (!file || !latest || rangeError) return;
    setError(null);

    const filename = safeName(latest.name);
    let writable: (WritableStream<StreamTargetChunk> & { abort: () => Promise<void> }) | undefined;
    const picker = (window as unknown as SavePickerWindow).showSaveFilePicker;
    if (picker) {
      try {
        const handle = await picker({
          suggestedName: filename,
          types: [{ description: "MP4 video", accept: { "video/mp4": [".mp4"] } }],
        });
        writable = await handle.createWritable();
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        // If the picker failed for another reason, fall back to in-memory Blob download.
      }
    }

    const abort = new AbortController();
    controller.current = abort;
    setProgress({ phase: "layout", done: 0 });
    try {
      const [{ exportVideo }, { cues }] = await Promise.all([import("../export/video.ts"), Promise.resolve(subtitlesOf(latest.words, latest.cues))]);
      const blob = await exportVideo({
        file,
        words: latest.words,
        cues,
        style: latest.style,
        picture: latest.picture,
        shape: latest.shape,
        duration: latest.duration,
        resolution: effectiveRes,
        quality,
        range: mode === "clip" && parsedFrom !== null && parsedTo !== null ? { from: parsedFrom, to: parsedTo } : undefined,
        writable,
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
        title: `Saved ${filename}`,
        description: `${frame.width} × ${frame.height}, ${clock(clipLength)}`,
      });
      onOpenChange(false);
    } catch (err) {
      if (writable && !writable.locked) void writable.abort().catch(() => {});
      if (abort.signal.aborted) return;
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      showError("The video could not be exported", err);
    } finally {
      controller.current = null;
      setProgress(null);
    }
  };

  const cancel = () => {
    controller.current?.abort();
  };

  const progressLabel =
    progress?.phase === "layout" ? "Preparing subtitles…" : `Exporting video, ${Math.floor((progress?.done ?? 0) * 100)}%`;
  const progressDetail =
    progress?.phase === "encode"
      ? progress.left !== undefined
        ? `about ${minutes(progress.left)} left`
        : `${clock(clipLength)} of video`
      : "";

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <Dialog size="sm" className="p-6">
        <Dialog.Title className="text-lg font-semibold">Export video</Dialog.Title>
        <Dialog.Description className="mt-1 text-sm text-kumo-subtle">
          Burns the subtitles into an MP4 file on this device, using the current look and position.
        </Dialog.Description>

        {!supported ? (
          <div className="mt-4">
            <Banner
              variant="error"
              icon={<WarningIcon weight="fill" />}
              title="Video export is not available in this browser"
              description="Open the app over HTTPS in Chrome, Edge, Safari 16.4+ or Firefox 130+, or export an .ass file to burn subtitles with FFmpeg or HandBrake."
            />
          </div>
        ) : !hasSource ? (
          <div className="mt-4 flex flex-col items-start gap-3 rounded-lg bg-kumo-tint p-4 text-sm text-kumo-subtle">
            <p className="text-pretty">Recordings are not copied into the browser. Choose the recording again to export it as video.</p>
            <Button size="sm" icon={FileVideoIcon} onClick={chooseAgain}>
              Choose recording
            </Button>
          </div>
        ) : busy ? (
          <div className="mt-5 flex flex-col gap-3">
            <Meter label={progressLabel} value={(progress?.done ?? 0) * 100} max={100} customValue={progressDetail} />
            <p className="text-xs text-kumo-subtle">
              Keep this tab open until it finishes. {frame.width} × {frame.height} MP4.
            </p>
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-4">
            {transcribing && (
              <p className="rounded-md bg-kumo-tint px-3 py-2 text-xs text-kumo-subtle">
                Transcription is still running. Only the first {clock(project.heard)} have subtitles so far.
              </p>
            )}

            <Row label="Range">
              <Tabs
                size="sm"
                aria-label="Export range"
                tabs={[
                  { value: "full", label: "Full" },
                  { value: "clip", label: "Clip" },
                ]}
                value={mode}
                onValueChange={(value) => setMode(value as "full" | "clip")}
              />
            </Row>

            {mode === "clip" && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-kumo-subtle">
                    From
                    <Input size="sm" value={fromText} onChange={(e) => setFromText(e.target.value)} placeholder="0:00" />
                  </label>
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-kumo-subtle">
                    To
                    <Input size="sm" value={toText} onChange={(e) => setToText(e.target.value)} placeholder={clock(duration)} />
                  </label>
                </div>
                {rangeError && <p className="text-xs text-kumo-danger">{rangeError}</p>}
              </div>
            )}

            {resTabs.length > 1 && (
              <Row label="Size">
                <Tabs
                  size="sm"
                  aria-label="Video size"
                  tabs={resTabs}
                  value={effectiveRes}
                  onValueChange={(value) => setResolution(value as ExportResolution)}
                />
              </Row>
            )}

            <Row label="Quality">
              <Tabs
                size="sm"
                aria-label="Video quality"
                tabs={[
                  { value: "medium", label: "Standard" },
                  { value: "high", label: "High" },
                ]}
                value={quality}
                onValueChange={(value) => setQuality(value as VideoExportQuality)}
              />
            </Row>

            <p className="text-xs tabular-nums text-kumo-subtle">
              Output: {frame.width} × {frame.height} MP4 · {clock(clipLength)}
              {!picture && ` (${shape} frame)`}
            </p>

            {!canStream && clipLength > 1200 && (
              <p className="text-xs text-kumo-subtle">
                Long exports hold the finished file in memory in this browser. Use 720p, a shorter clip, or Chrome/Edge for direct-to-disk saving.
              </p>
            )}

            {error && <p className="text-xs text-kumo-danger">{error}</p>}
          </div>
        )}

        <div className="mt-6 flex justify-end gap-2">
          {busy ? (
            <Button variant="secondary" onClick={cancel}>
              Cancel export
            </Button>
          ) : (
            <>
              <Dialog.Close render={<Button variant="secondary">Close</Button>} />
              {supported && hasSource && (
                <Button variant="primary" disabled={rangeError !== null} onClick={() => void start()}>
                  Export MP4
                </Button>
              )}
            </>
          )}
        </div>
      </Dialog>
    </Dialog.Root>
  );
}
