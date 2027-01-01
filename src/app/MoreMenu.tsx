import { DropdownMenu } from "@cloudflare/kumo";
import { canGoTo, redo, useSession } from "../state/session.ts";
import { openDialog } from "./dialogs.ts";
import { setLocale, useLocale, useT } from "./i18n.ts";
import { GithubIcon, GlobeIcon, InstallIcon, KeyboardIcon, MoonIcon, MoreIcon, NewsIcon, RedoIcon, SunIcon, TranslateIcon } from "./icons.tsx";
import { useInstall } from "./InstallButton.tsx";
import { IconButton } from "./parts.tsx";
import { HOME, REPOSITORY } from "./site.tsx";
import { setMode, useMode } from "./theme.ts";
import { VERSION } from "./version.ts";

/** What is rarely needed while working on a recording. On phones, also what has no room beside it. */
export function MoreMenu() {
  const isRecited = useSession((s) => s.project?.murottal !== undefined);
  const isBusy = useSession((s) => !s.project?.words.length || s.translation !== null);
  const canRedo = useSession((s) => canGoTo(s.future[0], s));
  const isDark = useMode() === "dark";
  const isIndonesian = useLocale() === "id";
  const { installed, install } = useInstall();
  const m = useT();
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger render={<IconButton label={m.moreMenu} icon={MoreIcon} />} />
      <DropdownMenu.Content align="end" className="min-w-60">
        <DropdownMenu.Item className="min-[22.5rem]:hidden" icon={RedoIcon} disabled={!canRedo} onClick={redo}>
          {m.redo}
        </DropdownMenu.Item>
        {!isRecited && (
          <DropdownMenu.Item className="sm:hidden" icon={TranslateIcon} disabled={isBusy} onClick={() => openDialog("translate")}>
            {m.translateBtn}
          </DropdownMenu.Item>
        )}
        <DropdownMenu.Separator className={isRecited ? "min-[22.5rem]:hidden" : "sm:hidden"} />
        <DropdownMenu.Item icon={isDark ? SunIcon : MoonIcon} onClick={() => setMode(isDark ? "light" : "dark")}>
          {isDark ? m.lightMode : m.darkMode}
        </DropdownMenu.Item>
        <DropdownMenu.Item icon={GlobeIcon} onClick={() => setLocale(isIndonesian ? "en" : "id")}>
          {m.switchLocaleLabel}
        </DropdownMenu.Item>
        {!installed && (
          <DropdownMenu.Item icon={InstallIcon} onClick={() => void install()}>
            {m.installAppLabel}
          </DropdownMenu.Item>
        )}
        <DropdownMenu.Item className="pointer-coarse:hidden" icon={KeyboardIcon} onClick={() => openDialog("shortcuts")}>
          {m.shortcuts}
          <DropdownMenu.Shortcut>?</DropdownMenu.Shortcut>
        </DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.LinkItem icon={NewsIcon} href={`${HOME}changelog.html`} target="_blank">
          {m.changelog}
          <DropdownMenu.Shortcut className="tracking-normal tabular-nums">v{VERSION}</DropdownMenu.Shortcut>
        </DropdownMenu.LinkItem>
        <DropdownMenu.LinkItem icon={GithubIcon} href={REPOSITORY} target="_blank" rel="noreferrer">
          {m.sourceCode}
        </DropdownMenu.LinkItem>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}
