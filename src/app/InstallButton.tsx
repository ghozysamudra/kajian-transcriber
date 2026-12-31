import { Button, Dialog, Tooltip } from "@cloudflare/kumo";
import { DownloadSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { detectInstallPlatform, promptInstall, useInstallState } from "../pwa/install.ts";
import { t, useT } from "./i18n.ts";
import { toasts } from "./parts.tsx";

/**
 * Triggers native PWA installation when supported (`beforeinstallprompt`), or opens concise platform-specific
 * install instructions (e.g., iOS Safari Share -> Add to Home Screen). Hidden once already installed.
 */
export function InstallButton({ compact = false }: { compact?: boolean }) {
  const { installed, canPrompt, installing } = useInstallState();
  const [guideOpen, setGuideOpen] = useState(false);
  const m = useT();

  if (installed) return null;

  const onClick = async () => {
    if (canPrompt) {
      const outcome = await promptInstall();
      if (outcome === "accepted") {
        toasts.add({ title: t().installDoneToast });
      }
      if (outcome !== "unavailable") return;
    }
    setGuideOpen(true);
  };

  const platform = detectInstallPlatform();
  const steps =
    platform === "ios"
      ? m.installStepsIos
      : platform === "macos-safari"
        ? m.installStepsMacSafari
        : m.installStepsBrowser;

  return (
    <>
      {compact ? (
        <Tooltip
          content={m.installAppLabel}
          render={
            <Button
              size="sm"
              shape="square"
              variant="ghost"
              icon={DownloadSimpleIcon}
              aria-label={m.installAppLabel}
              disabled={installing}
              onClick={() => void onClick()}
            />
          }
        />
      ) : (
        <Tooltip
          content={m.installAppLabel}
          render={
            <Button
              size="sm"
              variant="secondary"
              icon={DownloadSimpleIcon}
              disabled={installing}
              onClick={() => void onClick()}
            >
              <span className="max-sm:sr-only">{m.installAppBtn}</span>
            </Button>
          }
        />
      )}

      <Dialog.Root open={guideOpen} onOpenChange={setGuideOpen}>
        <Dialog size="sm" className="max-h-[90dvh] overflow-y-auto overscroll-contain p-6">
          <Dialog.Title className="text-lg font-semibold">{m.installDialogTitle}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-pretty text-kumo-subtle">
            {m.installDialogDesc}
          </Dialog.Description>
          <ol className="mt-4 flex list-decimal flex-col gap-2 ps-5 text-sm leading-relaxed text-kumo-default">
            {steps.map((step, i) => (
              <li key={i} className="text-pretty">
                {step}
              </li>
            ))}
          </ol>
          <p className="mt-4 text-xs text-pretty text-kumo-subtle">{m.installOfflineNote}</p>
          <div className="mt-6 flex justify-end">
            <Dialog.Close render={<Button variant="primary">{m.close}</Button>} />
          </div>
        </Dialog>
      </Dialog.Root>
    </>
  );
}
