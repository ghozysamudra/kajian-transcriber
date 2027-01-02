import { Button, Dialog } from "@cloudflare/kumo";
import { useDialog } from "./dialogs.ts";
import { useT } from "./i18n.ts";
import { COPY_KEYS, REDO_KEYS, UNDO_KEYS } from "./keys.ts";
import { Keys } from "./parts.tsx";

/** What can be done with the keyboard, without going to its button. */
export function ShortcutsDialog() {
  const m = useT();
  const groups: [title: string, shortcuts: [what: string, ...keys: string[][]][]][] = [
    [
      m.shortcutGroups.play,
      [
        [m.shortcutPlay, [m.spaceKey]],
        [m.shortcutSeek, ["←"], ["→"]],
        [m.shortcutZoom, ["+"], ["−"]],
      ],
    ],
    [
      m.shortcutGroups.edit,
      [
        [m.splitHere, ["S"]],
        [m.trimStart, ["["]],
        [m.trimEnd, ["]"]],
        [m.shortcutDelete, ["Delete"]],
        [m.addText, ["T"]],
        [m.shortcutWrite, ["Enter"]],
        [m.shortcutMove, ["←"], ["↑"], ["↓"], ["→"]],
        [m.shortcutCopy, COPY_KEYS],
        [m.undo, UNDO_KEYS],
        [m.redo, REDO_KEYS],
      ],
    ],
    [
      m.shortcutGroups.more,
      [
        [m.findSetting, ["/"]],
        [m.shortcuts, ["?"]],
      ],
    ],
  ];
  return (
    <Dialog.Root {...useDialog("shortcuts")}>
      <Dialog size="base" className="max-h-[90dvh] overflow-y-auto overscroll-contain p-6">
        <Dialog.Title className="text-lg font-semibold">{m.shortcuts}</Dialog.Title>
        {groups.map(([title, shortcuts]) => (
          <section key={title} className="mt-5">
            <h3 className="text-xs font-medium text-kumo-subtle">{title}</h3>
            <dl className="mt-1">
              {shortcuts.map(([what, ...keys]) => (
                <div key={what} className="flex min-h-8 items-center justify-between gap-4">
                  <dt className="text-pretty">{what}</dt>
                  <dd className="flex shrink-0 gap-1.5">
                    {keys.map((together) => (
                      <Keys key={together.join()}>{together}</Keys>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <div className="mt-6 flex justify-end">
          <Dialog.Close render={<Button variant="secondary">{m.close}</Button>} />
        </div>
      </Dialog>
    </Dialog.Root>
  );
}
