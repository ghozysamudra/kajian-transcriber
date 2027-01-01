import { useLocale, useT } from "./i18n.ts";
import { RELEASES } from "./releases.ts";
import { SitePage } from "./site.tsx";

/** The pictures of the major versions, by the names of their files. `scripts/build-pictures.mjs` draws them. */
const PICTURES = import.meta.glob<string>("./pictures/*.webp", { eager: true, import: "default" });

export function Changelog() {
  const m = useT();
  const locale = useLocale();
  return (
    <SitePage title={m.changelog} lead={m.changelogLead}>
      {RELEASES.map(({ version, date, picture, changes }, i) => (
        <section key={version} id={`v${version}`} className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-4 border-b border-kumo-hairline pb-3">
            <h2 className="text-lg font-semibold">v{version}</h2>
            <time dateTime={date} className="text-sm text-kumo-subtle">
              {new Date(`${date}T00:00`).toLocaleDateString(m.langTag, { day: "numeric", month: "long", year: "numeric" })}
            </time>
          </div>
          {picture && (
            <img
              // The newest is seen at once, the others when somebody gets to them.
              {...(i === 0 ? { fetchPriority: "high" } : { loading: "lazy" })}
              src={PICTURES[`./pictures/v${version}-${locale}.webp`]}
              alt={`${m.newInVersion(version)}: ${picture[locale].join("; ")}.`}
              width={1920}
              height={1080}
              className="picture h-auto w-full rounded-xl bg-kumo-tint"
            />
          )}
          <ul className="flex list-disc flex-col gap-2 ps-5 text-pretty marker:text-kumo-subtle">
            {changes[locale].map((change) => (
              <li key={change}>{change}</li>
            ))}
          </ul>
        </section>
      ))}
    </SitePage>
  );
}
