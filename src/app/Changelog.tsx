import { useLocale, useT } from "./i18n.ts";
import { RELEASES } from "./releases.ts";
import { SitePage } from "./site.tsx";

export function Changelog() {
  const m = useT();
  const locale = useLocale();
  return (
    <SitePage title={m.changelog} lead={m.changelogLead}>
      {RELEASES.map(({ version, date, changes }) => (
        <section key={version} id={`v${version}`} className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-4 border-b border-kumo-hairline pb-3">
            <h2 className="text-lg font-semibold">v{version}</h2>
            <time dateTime={date} className="text-sm text-kumo-subtle">
              {new Date(`${date}T00:00`).toLocaleDateString(m.langTag, { day: "numeric", month: "long", year: "numeric" })}
            </time>
          </div>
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
