import { Button, DropdownMenu } from "@cloudflare/kumo";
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
import { openDialog, useDialog } from "./dialogs.ts";
import { ExportVideoDialog } from "./ExportVideo.tsx";
import type { Feature } from "./features.tsx";
import { t, useT } from "./i18n.ts";
import { CaptionsIcon, CaretDownIcon, ClockIcon, CopyIcon, ExportIcon, GlobeIcon, PaletteIcon, TextFileIcon, VideoIcon, WordIcon } from "./icons.tsx";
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

const saving = (kind: Kind) => () => void save(kind).catch((error) => showError(t().saveFailedTitle, error));

/** Everything a recording can be taken along as, by what it is then. What most want comes first. */
export function useExports(): { title: string; items: Feature[] }[] {
  const m = useT();
  const copy = () => void copyText(toText(activeWordsOf(session.get().project)), t().transcriptCopied);
  return [
    {
      title: m.exportGroups.video,
      items: [{ id: "exportVideo", name: m.exportVideoItem, icon: VideoIcon, detail: ".mp4", run: () => openDialog("video") }],
    },
    {
      title: m.exportGroups.subtitles,
      items: [
        { id: "exportSrt", name: m.exportSrt, icon: CaptionsIcon, detail: ".srt", run: saving("srt") },
        { id: "exportAss", name: m.exportAss, icon: PaletteIcon, detail: ".ass", run: saving("ass") },
        { id: "exportVtt", name: m.exportVtt, icon: GlobeIcon, detail: ".vtt", run: saving("vtt") },
      ],
    },
    {
      title: m.exportGroups.text,
      items: [
        { id: "copyTranscript", name: m.copyTranscript, icon: CopyIcon, run: copy },
        { id: "exportDocx", name: m.exportDocx, icon: WordIcon, detail: ".docx", run: saving("docx") },
        { id: "exportTxt", name: m.exportTxt, icon: TextFileIcon, detail: ".txt", run: saving("txt") },
        { id: "exportTimes", name: m.exportTimes, icon: ClockIcon, detail: ".txt", run: saving("times") },
      ],
    },
  ];
}

export function ExportMenu() {
  const empty = useSession((s) => !s.project?.words.length);
  const track = useActiveTrack();
  const groups = useExports();
  const m = useT();
  return (
    <>
      <DropdownMenu>
        <DropdownMenu.Trigger
          render={
            <Button variant="primary" icon={ExportIcon} disabled={empty}>
              {m.exportBtn}
              <CaretDownIcon size={12} className="max-sm:hidden" />
            </Button>
          }
        />
        <DropdownMenu.Content align="end" className="min-w-72">
          {track !== "original" && (
            <DropdownMenu.Group>
              <DropdownMenu.Label className="text-xs font-medium text-kumo-default">{m.exportingTrackNote(m.translatedTrackBadge(m.langs[track]))}</DropdownMenu.Label>
              <DropdownMenu.Separator />
            </DropdownMenu.Group>
          )}
          {groups.map(({ title, items }, i) => (
            <DropdownMenu.Group key={title}>
              {i > 0 && <DropdownMenu.Separator />}
              <DropdownMenu.Label className="text-xs font-medium text-kumo-subtle">{title}</DropdownMenu.Label>
              {items.map(({ id, name, icon, detail, run }) => (
                <DropdownMenu.Item key={id} icon={icon} onClick={run}>
                  {name}
                  {detail && <DropdownMenu.Shortcut className="ps-6 tracking-normal">{detail}</DropdownMenu.Shortcut>}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Group>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu>
      <ExportVideoDialog {...useDialog("video")} />
    </>
  );
}
