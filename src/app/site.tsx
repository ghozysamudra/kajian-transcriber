import { Link, LinkButton, Tooltip, TooltipProvider } from "@cloudflare/kumo";
import { type ReactNode, useEffect } from "react";
import { useT } from "./i18n.ts";
import { GithubIcon } from "./icons.tsx";
import { InstallButton } from "./InstallButton.tsx";
import { LocaleButton, ModeButton } from "./parts.tsx";
import { VERSION } from "./version.ts";

export const HOME = import.meta.env.BASE_URL;
export const REPOSITORY = "https://github.com/ghozysamudra/kajian-transcriber";

/**
 * The top of every page but the workspace. `home` makes the name a link back to the app.
 *
 * What has no room beside its neighbour goes below it: the version below the name on most phones, and the buttons below
 * both where the page is narrower still. So neither a longer version number nor another button can make them overlap.
 * Below 22.5rem the name itself takes two lines, and the version is left to the footer's link.
 */
export function SiteHeader({ home = false }: { home?: boolean }) {
  const m = useT();
  const name = (
    <>
      <img src={`${HOME}icon.svg`} alt="" className="absolute start-0 top-1/2 size-6 -translate-y-1/2" />
      Kajian Transcriber
    </>
  );
  const nameClass = "font-medium max-[22.5rem]:leading-tight";
  // Close around the text, so that it does not run through the other line.
  const ring = "-mx-1 rounded-md px-1 outline-kumo-focus focus-visible:outline-2 focus-visible:outline-offset-0";
  return (
    <header className="flex min-h-14 flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 sm:px-6">
      <div className="relative flex grow basis-[min-content] flex-wrap items-center gap-x-3 ps-8.5">
        {home ? (
          <a href={HOME} className={`${nameClass} ${ring}`}>
            {name}
          </a>
        ) : (
          <span className={nameClass}>{name}</span>
        )}
        <a
          href={`${HOME}changelog.html`}
          aria-label={`${m.changelog}, v${VERSION}`}
          className={`relative text-xs text-kumo-subtle tabular-nums after:absolute after:inset-x-0 after:-inset-y-1 hover:text-kumo-default max-[22.5rem]:hidden ${ring}`}
        >
          v{VERSION}
        </a>
      </div>
      <div className="flex items-center gap-1">
        <InstallButton />
        <LocaleButton />
        <ModeButton />
        <Tooltip
          content={m.sourceCode}
          render={<LinkButton href={REPOSITORY} external shape="square" variant="ghost" icon={GithubIcon} aria-label={m.sourceCode} />}
        />
      </div>
    </header>
  );
}

export function SiteFooter() {
  const m = useT();
  return (
    <footer className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-kumo-subtle">
      <Link variant="current" href={`${HOME}changelog.html`}>
        {m.changelog}
      </Link>
      <Link variant="current" href={`${HOME}licenses.html`}>
        {m.licenses}
      </Link>
    </footer>
  );
}

/** A page to read, with an address of its own. */
export function SitePage({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} – Kajian Transcriber`;
  }, [title]);
  return (
    <TooltipProvider>
      <div className="min-h-dvh">
        <SiteHeader home />
        <main className="mx-auto flex max-w-176 flex-col gap-10 px-4 pt-[clamp(1.5rem,8vh,5rem)] pb-16">
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
            <p className="text-lg text-pretty text-kumo-subtle">{lead}</p>
          </div>
          {children}
          <SiteFooter />
        </main>
      </div>
    </TooltipProvider>
  );
}
