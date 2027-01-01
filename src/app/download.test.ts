import { expect, test } from "vitest";
import { fileNameOf } from "./download.ts";

test("a file has the name of its transcript, without what names of files can't have", () => {
  expect(fileNameOf("Kajian: Keutamaan Ilmu", ".dua-bahasa.srt")).toBe("Kajian Keutamaan Ilmu.dua-bahasa.srt");
  expect(fileNameOf('a/b\\c*"d"?', ".kajian")).toBe("a b c d.kajian");
  expect(fileNameOf("فضل العلم", ".txt")).toBe("فضل العلم.txt");
  expect(fileNameOf(" ?? ", ".txt")).toBe("transcript.txt");
});
