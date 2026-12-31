import { Button, DropdownMenu } from "@cloudflare/kumo";
import { CaretDownIcon, ClockIcon, ClosedCaptioningIcon, CopyIcon, ExportIcon, FileTextIcon, GlobeIcon, PaletteIcon } from "@phosphor-icons/react";
import { toAss } from "../export/ass.ts";
import { clock, toSrt, toText, toVtt } from "../export/plain.ts";
import { subtitlesOf } from "../state/cues.ts";
import { session, useSession } from "../state/session.ts";
import { copyText, showError, toasts } from "./parts.tsx";
import { layOut } from "./layout.tsx";

const SIZES = { "16:9": { width: 1920, height: 1080 }, "9:16": { width: 1080, height: 1920 }, "1:1": { width: 1080, height: 1080 } };

type Kind = "srt" | "txt" | "times" | "vtt" | "ass";

async function save(kind: Kind) {
  const { project, progress } = session.get();
  if (!project) return;
  const { words, name, style } = project;
  const { cues } = subtitlesOf(words, project.cues);
  const write = {
    srt: () => toSrt(words, cues),
    vtt: () => toVtt(words, cues),
    txt: () => toText(words),
    times: () => toText(words, { times: true }),
    ass: async () => {
      const frame = project.picture ?? SIZES[project.shape];
      return toAss(words, cues, await layOut(words, cues, style, frame), style, frame, name);
    },
  }[kind];
  const text = await write();
  const extension = kind === "times" ? "txt" : kind;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  link.download = `${name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "transcript"}.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  toasts.add({
    title: `Saved ${link.download}`,
    description: [
      progress && `Only the first ${clock(project.heard)} are transcribed so far.`,
      kind === "ass" && `Install the fonts ${style.font} and ${style.arabicFont} where you play it or burn it in.`,
    ]
      .filter(Boolean)
      .join(" "),
  });
}

export function ExportMenu() {
  const empty = useSession((s) => !s.project?.words.length);
  const run = (kind: Kind) => () => {
    save(kind).catch((error) => showError("The file could not be saved", error));
  };
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button variant="primary" icon={ExportIcon} disabled={empty}>
            Export
            <CaretDownIcon size={12} aria-hidden />
          </Button>
        }
      />
      <DropdownMenu.Content align="end" className="min-w-64">
        <DropdownMenu.Item icon={ClosedCaptioningIcon} onClick={run("srt")}>
          Subtitles (.srt)
        </DropdownMenu.Item>
        <DropdownMenu.Item icon={FileTextIcon} onClick={run("txt")}>
          Transcript (.txt)
        </DropdownMenu.Item>
        <DropdownMenu.Item icon={ClockIcon} onClick={run("times")}>
          Transcript with times (.txt)
        </DropdownMenu.Item>
        <DropdownMenu.Item
          icon={CopyIcon}
          onClick={() => void copyText(toText(session.get().project?.words ?? []), "Transcript copied")}
        >
          Copy transcript
        </DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item icon={PaletteIcon} onClick={run("ass")}>
          Subtitles with their look (.ass)
        </DropdownMenu.Item>
        <DropdownMenu.Item icon={GlobeIcon} onClick={run("vtt")}>
          Web subtitles (.vtt)
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}
