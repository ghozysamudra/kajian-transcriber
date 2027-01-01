import { Button, DropdownMenu } from "@cloudflare/kumo";
import { CaretDownIcon, ClockIcon, ClosedCaptioningIcon, CopyIcon, ExportIcon, FileDocIcon, FileTextIcon, FileVideoIcon, GlobeIcon, PaletteIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { toAss } from "../export/ass.ts";
import { toDocx } from "../export/docx.ts";
import { SHAPE_SIZES } from "../export/draw.ts";
import { clock, toSrt, toText, toVtt } from "../export/plain.ts";
import { EDITIONS } from "../quran/meaning.ts";
import { activeTrackOf, activeWordsOf, commentaryOf, subtitlesOf, useActiveTrack } from "../state/cues.ts";
import { heardOf } from "../state/cut.ts";
import { subtitlesReady } from "../state/quran.ts";
import { session, useSession } from "../state/session.ts";
import { versesTimed } from "../state/timing.ts";
import { QURAN_FONT } from "../style/fonts.ts";
import { ExportVideoDialog } from "./ExportVideo.tsx";
import { t, useT } from "./i18n.ts";
import { layOut } from "./layout.tsx";
import { copyText, showError, toasts } from "./parts.tsx";

type Kind = "srt" | "txt" | "times" | "docx" | "vtt" | "ass";

async function save(kind: Kind) {
  const id = session.get().project?.id;
  if (kind !== "txt" && kind !== "docx") {
    const mention = setTimeout(() => toasts.add({ title: t().exportWaits }), 1000);
    await versesTimed().finally(() => clearTimeout(mention));
  }
  if (kind !== "txt" && kind !== "times") await subtitlesReady();
  const { project, progress } = session.get();
  if (!project || project.id !== id) return;
  const m = t();
  const track = activeTrackOf(project);
  const { name, style } = project;
  const { words, cues } = subtitlesOf(project);
  const write = {
    srt: () => toSrt(words, cues),
    vtt: () => toVtt(words, cues),
    txt: () => toText(words),
    times: () => toText(words, { times: true }),
    docx: () => {
      const commentary = commentaryOf(project);
      const { name: source, version } = EDITIONS[commentary.lang];
      const recited = project.murottal !== undefined && track === "original";
      return toDocx({ title: name, words, options: project.cues, commentary, recited, credit: m.meaningCredit(source, version) });
    },
    ass: async () => {
      const frame = project.picture ?? SHAPE_SIZES[project.shape]["1080p"];
      return toAss(words, cues, await layOut(words, cues, style, frame), style, frame, name);
    },
  }[kind];
  const written = await write();
  const file = typeof written === "string" ? new Blob([written], { type: "text/plain;charset=utf-8" }) : written;
  const extension = kind === "times" ? "txt" : kind;
  const base = name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "transcript";
  const suffix = track === "original" ? "" : `.${track}`;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `${base}${suffix}.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  toasts.add({
    title: m.savedFile(link.download),
    description: [
      progress && !progress.again && m.partialExportNote(clock(heardOf(project))),
      kind === "ass" && m.assFontsNote(style.font, style.arabicFont),
      kind === "docx" && words.some((w) => w.quran) && m.docxFontNote(QURAN_FONT.name),
    ]
      .filter(Boolean)
      .join(" "),
  });
}

export function ExportMenu() {
  const empty = useSession((s) => !s.project?.words.length);
  const track = useActiveTrack();
  const [videoOpen, setVideoOpen] = useState(false);
  const m = useT();
  const run = (kind: Kind) => () => {
    save(kind).catch((error) => showError(t().saveFailedTitle, error));
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenu.Trigger
          render={
            <Button variant="primary" icon={ExportIcon} disabled={empty}>
              {m.exportBtn}
              <CaretDownIcon size={12} aria-hidden />
            </Button>
          }
        />
        <DropdownMenu.Content align="end" className="min-w-64">
          <DropdownMenu.Group>
            {track !== "original" && (
              <>
                <DropdownMenu.Label className="text-xs font-medium text-kumo-subtle">
                  {m.exportingTrackNote(m.translatedTrackBadge(m.langs[track]))}
                </DropdownMenu.Label>
                <DropdownMenu.Separator />
              </>
            )}
            <DropdownMenu.Item icon={FileVideoIcon} onClick={() => setVideoOpen(true)}>
              {m.exportVideoItem}
            </DropdownMenu.Item>
            <DropdownMenu.Separator />
            <DropdownMenu.Item icon={ClosedCaptioningIcon} onClick={run("srt")}>
              {m.exportSrt}
            </DropdownMenu.Item>
            <DropdownMenu.Item icon={FileTextIcon} onClick={run("txt")}>
              {m.exportTxt}
            </DropdownMenu.Item>
            <DropdownMenu.Item icon={ClockIcon} onClick={run("times")}>
              {m.exportTimes}
            </DropdownMenu.Item>
            <DropdownMenu.Item icon={FileDocIcon} onClick={run("docx")}>
              {m.exportDocx}
            </DropdownMenu.Item>
            <DropdownMenu.Item
              icon={CopyIcon}
              onClick={() => void copyText(toText(activeWordsOf(session.get().project)), m.transcriptCopied)}
            >
              {m.copyTranscript}
            </DropdownMenu.Item>
            <DropdownMenu.Separator />
            <DropdownMenu.Item icon={PaletteIcon} onClick={run("ass")}>
              {m.exportAss}
            </DropdownMenu.Item>
            <DropdownMenu.Item icon={GlobeIcon} onClick={run("vtt")}>
              {m.exportVtt}
            </DropdownMenu.Item>
          </DropdownMenu.Group>
        </DropdownMenu.Content>
      </DropdownMenu>
      <ExportVideoDialog open={videoOpen} onOpenChange={setVideoOpen} />
    </>
  );
}
