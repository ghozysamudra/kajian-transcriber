import { Button, Dialog, Tooltip } from "@cloudflare/kumo";
import { detectInstallPlatform, promptInstall, useInstallState } from "../pwa/install.ts";
import { openDialog, useDialog } from "./dialogs.ts";
import { t, useT } from "./i18n.ts";
import { InstallIcon } from "./icons.tsx";
import { toasts } from "./parts.tsx";

/** Installs the app where the browser can, or opens a dialog that says how. Once it's installed, there is nothing to do. */
export function useInstall() {
  const { installed, canPrompt, installing } = useInstallState();
  const install = async () => {
    if (canPrompt) {
      const outcome = await promptInstall();
      if (outcome === "accepted") toasts.add({ title: t().installDoneToast });
      if (outcome !== "unavailable") return;
    }
    openDialog("install");
  };
  return { installed, installing, install };
}

export function InstallButton() {
  const { installed, installing, install } = useInstall();
  const m = useT();
  if (installed) return null;
  return (
    <>
      <Tooltip
        content={m.installAppLabel}
        render={
          <Button size="sm" variant="secondary" icon={InstallIcon} disabled={installing} onClick={() => void install()}>
            <span className="max-sm:sr-only">{m.installAppBtn}</span>
          </Button>
        }
      />
      <InstallGuide />
    </>
  );
}

/** How to install the app in a browser that can't do it by itself, such as Safari on an iPhone. */
export function InstallGuide() {
  const m = useT();
  const steps = { ios: m.installStepsIos, "macos-safari": m.installStepsMacSafari, other: m.installStepsBrowser }[detectInstallPlatform()];
  return (
    <Dialog.Root {...useDialog("install")}>
      <Dialog size="sm" className="max-h-[90dvh] overflow-y-auto overscroll-contain p-6">
        <Dialog.Title className="text-lg font-semibold">{m.installDialogTitle}</Dialog.Title>
        <Dialog.Description className="mt-1 text-sm text-pretty text-kumo-subtle">{m.installDialogDesc}</Dialog.Description>
        <ol className="mt-4 flex list-decimal flex-col gap-2 ps-5 text-sm leading-relaxed text-kumo-default">
          {steps.map((step) => (
            <li key={step} className="text-pretty">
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
  );
}
