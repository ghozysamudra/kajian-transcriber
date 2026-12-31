import { expect, test, vi } from "vitest";
import { type FileLink, openLink } from "./link.ts";

const file = new File(["x"], "Kajian.mp4");
const link = (state: PermissionState, answer: PermissionState = state) => {
  const requestPermission = vi.fn(async () => answer);
  return { queryPermission: async () => state, requestPermission, getFile: async () => file } as unknown as FileLink & { requestPermission: typeof requestPermission };
};

test("opens a file that is still permitted without asking", async () => {
  const granted = link("granted");
  expect(await openLink(granted, true)).toBe(file);
  expect(granted.requestPermission).not.toHaveBeenCalled();
});

test("asks for permission only when it may", async () => {
  const waiting = link("prompt", "granted");
  expect(await openLink(waiting, false)).toBeNull();
  expect(waiting.requestPermission).not.toHaveBeenCalled();
  expect(await openLink(waiting, true)).toBe(file);
  expect(await openLink(link("prompt", "denied"), true)).toBeNull();
});
