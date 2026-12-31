import { describe, expect, it, vi } from "vitest";
import { _resetInstallForTest, type BeforeInstallPromptEvent, detectInstallPlatform, promptInstall } from "./install.ts";

describe("PWA install manager", () => {
  it("detects iOS, macOS Safari, and Chromium/other browsers accurately for fallback instructions", () => {
    expect(
      detectInstallPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1", 5),
    ).toBe("ios");
    expect(
      detectInstallPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15", 5),
    ).toBe("ios");
    expect(
      detectInstallPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", 0),
    ).toBe("macos-safari");
    expect(
      detectInstallPlatform("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36", 0),
    ).toBe("other");
  });

  it("returns unavailable when no deferred prompt exists and invokes prompt() when available", async () => {
    _resetInstallForTest({}, null);
    expect(await promptInstall()).toBe("unavailable");

    const prompt = vi.fn().mockResolvedValue(undefined);
    const fakeEvent = {
      platforms: ["web"],
      prompt,
      userChoice: Promise.resolve({ outcome: "accepted" as const, platform: "web" }),
    } as unknown as BeforeInstallPromptEvent;

    _resetInstallForTest({}, fakeEvent);
    expect(await promptInstall()).toBe("accepted");
    expect(prompt).toHaveBeenCalledTimes(1);
    // Consumed once used.
    expect(await promptInstall()).toBe("unavailable");
  });
});
