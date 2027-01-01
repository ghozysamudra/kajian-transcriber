import { type Cue, cueLines } from "../pipeline/cues.ts";
import { lineText } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";

/** 3723.5 → "01:02:03,500" */
export function timecode(seconds: number, separator: "," | "."): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return `${two(ms / 3_600_000)}:${two((ms / 60_000) % 60)}:${two((ms / 1000) % 60)}${separator}${String(ms % 1000).padStart(3, "0")}`;
}

/** 3723.5 → "1:02:03", 63 → "1:03" */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n: number) => String(n).padStart(2, "0");
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/** To a tenth of a second, which is as far as the ear goes: 63.52 → "1:03.5" */
export function exact(seconds: number): string {
  const tenths = Math.round(Math.max(0, seconds) * 10);
  return `${clock(Math.floor(tenths / 10))}.${tenths % 10}`;
}

export function toSrt(words: Word[], cues: Cue[]): string {
  return cues
    .map((c, i) => `${i + 1}\r\n${timecode(c.start, ",")} --> ${timecode(c.end, ",")}\r\n${cueLines(words, c).map(lineText).join("\r\n")}\r\n`)
    .join("\r\n");
}

export function toVtt(words: Word[], cues: Cue[], settings = ""): string {
  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = cues.map((c) => {
    const text = cueLines(words, c)
      .map((line) => escape(lineText(line)))
      .join("\n");
    return `${timecode(c.start, ".")} --> ${timecode(c.end, ".")}${settings && ` ${settings}`}\n${text}\n`;
  });
  return ["WEBVTT\n", ...body].join("\n");
}

/** Words grouped into the paragraphs of the transcript, as index ranges. */
export function paragraphs(words: Word[]): { from: number; to: number }[] {
  const list: { from: number; to: number }[] = [];
  words.forEach((w, i) => {
    if (w.para || i === 0) list.push({ from: i, to: i + 1 });
    else list[list.length - 1].to = i + 1;
  });
  return list;
}

export function toText(words: Word[], { times = false } = {}): string {
  const text = paragraphs(words).map(({ from, to }) => (times ? `[${clock(words[from].start)}] ` : "") + lineText(words.slice(from, to)));
  return text.length ? `${text.join("\n\n")}\n` : "";
}
