import { Button, Input } from "@cloudflare/kumo";
import { CaretDownIcon, CaretUpIcon, XIcon } from "@phosphor-icons/react";
import { type KeyboardEvent, useState } from "react";
import { replaced } from "../pipeline/search.ts";
import { activeWordsOf } from "../state/cues.ts";
import { replaceAll, session } from "../state/session.ts";
import { useT } from "./i18n.ts";
import { IconButton, toasts } from "./parts.tsx";
import type { Found } from "./Words.tsx";

interface Props {
  query: string;
  onQuery: (query: string) => void;
  found: Found | null;
  onStep: (by: 1 | -1) => void;
  onClose: () => void;
}

export function FindBar({ query, onQuery, found, onStep, onClose }: Props) {
  const [by, setBy] = useState("");
  const count = found?.ranges.length ?? 0;
  const m = useT();

  const replace = (ranges: Found["ranges"]) => {
    const words = activeWordsOf(session.get().project);
    replaceAll(ranges.map(({ from, to }) => ({ from, to, text: replaced(words.slice(from, to), query, by) })));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    if (e.key === "Enter") {
      e.preventDefault();
      onStep(e.shiftKey ? -1 : 1);
    }
  };

  return (
    <search className="flex flex-col gap-2 border-b border-kumo-hairline px-4 pb-3" onKeyDown={onKeyDown}>
      <div className="flex items-center gap-1">
        <Input size="sm" className="min-w-0 flex-1" aria-label={m.findPlaceholder} placeholder={m.findPlaceholder} dir="auto" autoFocus value={query} onChange={(e) => onQuery(e.target.value)} />
        <span className="min-w-14 px-1 text-center text-xs tabular-nums text-kumo-subtle" role="status">
          {query.trim() ? (count ? m.matchOf((found?.current ?? 0) + 1, count) : m.noMatches) : ""}
        </span>
        <IconButton size="sm" label={m.prevMatch} icon={CaretUpIcon} disabled={!count} onClick={() => onStep(-1)} />
        <IconButton size="sm" label={m.nextMatch} icon={CaretDownIcon} disabled={!count} onClick={() => onStep(1)} />
        <IconButton size="sm" label={m.closeSearch} icon={XIcon} onClick={onClose} />
      </div>
      <div className="flex items-center gap-2">
        <Input size="sm" className="min-w-0 flex-1" aria-label={m.replacePlaceholder} placeholder={m.replacePlaceholder} dir="auto" value={by} onChange={(e) => setBy(e.target.value)} />
        <Button size="sm" disabled={!count} onClick={() => found && replace([found.ranges[found.current]])}>
          {m.replaceOne}
        </Button>
        <Button
          size="sm"
          disabled={!count}
          onClick={() => {
            if (!found) return;
            replace(found.ranges);
            toasts.add({ title: m.replacedCount(count) });
          }}
        >
          {m.replaceAll}
        </Button>
      </div>
    </search>
  );
}
