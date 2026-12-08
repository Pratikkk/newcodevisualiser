"use client";

import { useEffect } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";

export interface PaletteCommand {
  label: string;
  group: string;
  icon?: React.ReactNode;
  /** static hint shown on the right, e.g. "Shift+D" */
  shortcut?: string;
  action: () => void;
  disabled?: boolean;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: PaletteCommand[];
}

/** Cmd/Ctrl+K command palette, grouped by section and keyboard searchable. */
export function CommandPalette({ open, onOpenChange, commands }: Props) {
  // keep the palette responsive to the same shortcut that opens it
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, [open, onOpenChange]);

  // group order follows first appearance in the commands array
  const groups: { name: string; items: PaletteCommand[] }[] = [];
  for (const cmd of commands) {
    let g = groups.find((x) => x.name === cmd.group);
    if (!g) {
      g = { name: cmd.group, items: [] };
      groups.push(g);
    }
    g.items.push(cmd);
  }

  const run = (cmd: PaletteCommand) => {
    onOpenChange(false);
    // let the dialog close before the action changes the UI beneath it
    requestAnimationFrame(cmd.action);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      aria-label="Command palette"
    >
      <CommandInput placeholder="Type a command or search..." aria-label="Search commands" />
      <CommandList className="max-h-[320px]">
        <CommandEmpty>No matching command.</CommandEmpty>
        {groups.map((g, gi) => (
          <div key={g.name}>
            {gi > 0 && <CommandSeparator />}
            <CommandGroup heading={g.name}>
              {g.items.map((cmd) => (
                <CommandItem
                  key={`${g.name}:${cmd.label}`}
                  value={`${cmd.group} ${cmd.label}`}
                  onSelect={() => run(cmd)}
                  disabled={cmd.disabled}
                  className="gap-2"
                >
                  {cmd.icon && <span className="shrink-0 text-zinc-500 dark:text-zinc-400">{cmd.icon}</span>}
                  <span className="flex-1 truncate">{cmd.label}</span>
                  {cmd.shortcut && (
                    <kbd className="rounded border border-zinc-300 bg-white px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                      {cmd.shortcut}
                    </kbd>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </div>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
