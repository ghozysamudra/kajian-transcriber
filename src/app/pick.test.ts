import { afterEach, expect, test } from "vitest";
import { getLocale, setLocale } from "./i18n.ts";
import { problemWith } from "./pick.ts";

const file = (name: string, type: string, start: string) =>
  new File([Uint8Array.from(start.padEnd(64, "\0"), (c) => c.charCodeAt(0))], name, { type });

afterEach(() => {
  setLocale("id");
});

test("defaults to Indonesian and switches to English", () => {
  expect(getLocale()).toBe("id");
  setLocale("en");
  expect(getLocale()).toBe("en");
});

test("accepts sound and video, whatever they are called", async () => {
  const good = [
    file("Kajian.mp3", "audio/mpeg", "ID3\x04"),
    file("WhatsApp Audio 2026-12-30 at 20.15.01.mpeg", "video/mpeg", "ID3\x04"),
    file("Kajian.MP4", "video/mp4", "\0\0\0\x20ftypisom"),
    file("00001.MTS", "", "\0\0\0\0G@\0\x10"),
    file("rekaman.ts", "text/vnd.trolltech.linguist", "G@\0\x10"),
    file("voice.wav", "audio/wav", "RIFF\x24\0\0\0WAVEfmt "),
  ];
  for (const f of good) expect([f.name, await problemWith(f)]).toEqual([f.name, null]);
});

test("says which formats a browser cannot read (ID and EN)", async () => {
  expect(await problemWith(file("Kajian.avi", "video/x-msvideo", "RIFF\x24\0\0\0AVI LIST"))).toMatch(/^File AVI/);
  expect(await problemWith(file("renamed.mp4", "video/mp4", "RIFF\n\0\0\0AVI LIST"))).toMatch(/^File AVI/);
  expect(await problemWith(file("Kajian.wmv", "video/x-ms-wmv", "\x30\x26\xb2\x75\x8e\x66\xcf\x11"))).toMatch(/^File WMV/);
  expect(await problemWith(file("Kajian.mpg", "video/mpeg", "\0\0\x01\xba\x44"))).toMatch(/^File MPG/);
  expect(await problemWith(file("voice.amr", "audio/amr", "#!AMR\n"))).toMatch(/^File AMR/);

  setLocale("en");
  expect(await problemWith(file("Kajian.avi", "video/x-msvideo", "RIFF\x24\0\0\0AVI LIST"))).toMatch(/^AVI files/);
  expect(await problemWith(file("voice.amr", "audio/amr", "#!AMR\n"))).toMatch(/^AMR files/);
});

test("refuses other files", async () => {
  expect(await problemWith(file("Jadwal.pdf", "application/pdf", "%PDF-1.7"))).toMatch(/bukan file audio maupun video/);
  setLocale("en");
  expect(await problemWith(file("Jadwal.pdf", "application/pdf", "%PDF-1.7"))).toMatch(/neither sound nor video/);
});
