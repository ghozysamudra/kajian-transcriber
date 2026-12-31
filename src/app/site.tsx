import { Link, LinkButton, Tooltip, TooltipProvider } from "@cloudflare/kumo";
import { GithubLogoIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect } from "react";
import { useT } from "./i18n.ts";
import { InstallButton } from "./InstallButton.tsx";
import { LocaleButton, ModeButton } from "./parts.tsx";
import { VERSION } from "./version.ts";

const HOME = import.meta.env.BASE_URL;
const REPOSITORY = "https://github.com/ghozysamudra/kajian-transcriber";

/** The top of every page but the workspace. `home` makes the name a link back to the app. */
export function SiteHeader({ home = false }: { home?: boolean }) {
  const m = useT();
  const name = (
    <>
      <img src={`${HOME}icon.svg`} alt="" className="size-6" />
      Kajian Transcriber
    </>
  );
  const nameClass = "flex items-center gap-2.5 rounded-md font-medium whitespace-nowrap";
  return (
    <header className="flex h-14 items-center justify-between gap-2 px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-2">
        {home ? (
          <a href={HOME} className={`${nameClass} outline-kumo-focus focus-visible:outline-2 focus-visible:outline-offset-2`}>
            {name}
          </a>
        ) : (
          <span className={nameClass}>{name}</span>
        )}
        <a
          href={`${HOME}changelog.html`}
          aria-label={`${m.changelog}, v${VERSION}`}
          className="rounded-md px-1 py-1 text-xs text-kumo-subtle tabular-nums outline-kumo-focus hover:text-kumo-default focus-visible:outline-2"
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
          render={<LinkButton href={REPOSITORY} external shape="square" variant="ghost" icon={GithubLogoIcon} aria-label={m.sourceCode} />}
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
