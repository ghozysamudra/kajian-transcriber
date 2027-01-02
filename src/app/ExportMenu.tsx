import { Button, DropdownMenu } from "@cloudflare/kumo";
import { toAss } from "../export/ass.ts";
import { toDocx } from "../export/docx.ts";
import { SHAPE_SIZES } from "../export/draw.ts";
import { clock, toSrt, toText, toVtt } from "../export/plain.ts";
import { EDITIONS } from "../quran/meaning.ts";
import { writingOf } from "../quran/writing.ts";
import { BACKUP } from "../state/backup.ts";
import { activeTrackOf, commentaryOf, secondWordsOf, shownWordsOf, styleOf, subtitlesOf } from "../state/cues.ts";
import { heardOf } from "../state/cut.ts";
import { subtitlesReady } from "../state/quran.ts";
import { session, useSession } from "../state/session.ts";
import { versesTimed } from "../state/timing.ts";
import { HAFS_FONT, quranFont } from "../style/fonts.ts";
import { saveBackup } from "./backups.ts";
import { openDialog, useDialog } from "./dialogs.ts";
import { download, fileNameOf } from "./download.ts";
import { ExportVideoDialog } from "./ExportVideo.tsx";
import type { Feature } from "./features.tsx";
import { t, useT } from "./i18n.ts";
import { BackupIcon, CaptionsIcon, CaretDownIcon, ClockIcon, CopyIcon, ExportIcon, GlobeIcon, PaletteIcon, TextFileIcon, VideoIcon, WordIcon } from "./icons.tsx";
import { layOut } from "./layout.tsx";
import { copyText, showError, toasts } from "./parts.tsx";
import { suffixOf, useExportedTracks } from "./tracks.ts";

type Kind = "srt" | "txt" | "times" | "docx" | "vtt" | "ass";

async function save(kind: Kind) {
  const id = session.get().project?.id;
  if (kind !== "txt" && kind !== "docx") {
    const mention = setTimeout(() => toasts.add({ title: t().exportWaits }), 1000);
    await versesTimed().finally(() => clearTimeout(mention));
  }
  const options = session.get().project?.cues;
  // Plain text has no translation of the verses in it, but it can have them written in another way.
  if ((kind !== "txt" && kind !== "times") || (options && writingOf(options) !== null)) await subtitlesReady();
  const { project, progress } = session.get();
  if (!project || project.id !== id) return;
  const m = t();
  const track = activeTrackOf(project);
  const { name } = project;
  const style = styleOf(project);
  const { words, cues } = subtitlesOf(project);
  const second = secondWordsOf(project);
  const verseFont = quranFont(project.cues);
  const write = {
    srt: () => toSrt(words, cues),
    vtt: () => toVtt(words, cues),
    txt: () => toText(words, { second }),
    times: () => toText(words, { times: true, second }),
    docx: () => {
      const commentary = commentaryOf(project);
      const langs = commentary.secondLang ? [commentary.lang, commentary.secondLang] : [commentary.lang];
      const credit = langs.map((l) => m.meaningCredit(EDITIONS[l].name, EDITIONS[l].version)).join(" ");
      const recited = project.murottal !== undefined && track === "original";
      return toDocx({ title: name, words, second, options: project.cues, commentary, recited, credit });
    },
    ass: async () => {
      const frame = project.picture ?? SHAPE_SIZES[project.shape]["1080p"];
      return toAss(words, cues, await layOut(words, cues, style, frame), style, frame, name);
    },
  }[kind];
  const written = await write();
  const file = typeof written === "string" ? new Blob([written], { type: "text/plain;charset=utf-8" }) : written;
  const extension = kind === "times" ? "txt" : kind;
  const saved = fileNameOf(name, `${suffixOf(project)}.${extension}`);
  download(file, saved);
  toasts.add({
    title: m.savedFile(saved),
    description: [
      progress && !progress.again && m.partialExportNote(clock(heardOf(project))),
      kind === "ass" && m.assFontsNote(style.font, style.arabicFont),
      kind === "docx" && words.some((w) => w.quran) && (verseFont === HAFS_FONT ? m.docxHafsNote : m.docxFontNote)(verseFont.name),
    ]
      .filter(Boolean)
      .join(" "),
  });
}

const saving = (kind: Kind) => () => void save(kind).catch((error) => showError(t().saveFailedTitle, error));

/** Everything a recording can be taken along as, by what it is then. What most want comes first. */
export function useExports(): { title: string; items: Feature[] }[] {
  const m = useT();
  const backUp = () => {
    const { project } = session.get();
    if (project) void saveBackup(project);
  };
  const copy = () => {
    const { project } = session.get();
    void copyText(toText(shownWordsOf(project), { second: secondWordsOf(project) }), t().transcriptCopied);
  };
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
    {
      title: m.exportGroups.backup,
      items: [{ id: "exportBackup", name: m.exportBackup, icon: BackupIcon, detail: BACKUP, run: backUp }],
    },
  ];
}

export function ExportMenu() {
  const empty = useSession((s) => !s.project?.words.length);
  const tracks = useExportedTracks();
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
          {tracks && (
            <DropdownMenu.Group>
              <DropdownMenu.Label className="text-xs font-medium text-kumo-default">{tracks}</DropdownMenu.Label>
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
