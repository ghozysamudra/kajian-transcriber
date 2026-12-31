import { Badge, Link } from "@cloudflare/kumo";
import { CaretRightIcon } from "@phosphor-icons/react";
import { useLocale, useT } from "./i18n.ts";
import { SitePage } from "./site.tsx";
import { WORKS } from "./works.ts";

export function Licenses() {
  const m = useT();
  const locale = useLocale();
  return (
    <SitePage title={m.licenses} lead={m.licensesLead}>
      <ul className="overflow-hidden rounded-lg bg-kumo-base ring ring-kumo-hairline">
        {WORKS.map(({ name, license, about, links, text }) => (
          <li key={name} className="flex flex-col gap-2 border-t border-kumo-hairline p-4 first:border-t-0 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="min-w-0 font-medium">{name}</h2>
              <Badge variant="secondary" className="shrink-0">
                {license}
              </Badge>
            </div>
            <p className="text-pretty text-kumo-subtle">{about[locale]}</p>
            {links.map((link) => (
              <Link key={link} href={link} target="_blank" rel="noreferrer" className="w-fit max-w-full text-sm wrap-anywhere">
                {link.replace(/^https:\/\/|\/$/g, "")}
              </Link>
            ))}
            {/* The browser's own disclosure: searching the page finds the text in it and opens it. */}
            <details className="group">
              <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-md py-1 text-sm text-kumo-subtle outline-kumo-focus hover:text-kumo-default focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
                <CaretRightIcon size={12} aria-hidden className="group-open:rotate-90" />
                {m.licenseText}
                <span className="sr-only">: {name}</span>
              </summary>
              <pre lang="en" className="mt-2 rounded-md bg-kumo-canvas p-4 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap">
                {text}
              </pre>
            </details>
          </li>
        ))}
      </ul>
    </SitePage>
  );
}
