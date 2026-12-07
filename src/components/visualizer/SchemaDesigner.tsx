"use client";

// ---------------------------------------------------------------------------
// SchemaDesigner — paste (or auto-pull) CREATE TABLE DDL and generate
// plausible INSERT statements for it. FK-aware: referenced tables are
// generated first so foreign-key values are valid. Generated rows can be
// copied or appended straight into the editor.
// ---------------------------------------------------------------------------

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table2, Wand2, ClipboardCopy, ArrowDownToLine } from "lucide-react";
import { generateSampleData, extractDdl } from "@/lib/sample-data";
import { useToast } from "@/hooks/use-toast";

export function SchemaDesigner({
  open,
  onOpenChange,
  code,
  onInsert,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** current editor code — used to prefill the DDL box */
  code: string;
  /** called with the generated INSERT statements to append to the editor */
  onInsert: (inserts: string) => void;
}) {
  const { toast } = useToast();
  const [ddl, setDdl] = useState(() => extractDdl(code));
  const [rows, setRows] = useState(5);
  const [output, setOutput] = useState("");

  const generate = () => {
    const { tables, error } = generateSampleData(ddl, rows);
    if (error) {
      setOutput("");
      toast({ title: "Could not generate data", description: error });
      return;
    }
    setOutput(tables.map((t) => t.statements.join("\n")).join("\n\n"));
    toast({
      title: `Generated rows for ${tables.length} table${tables.length === 1 ? "" : "s"}`,
      description: "Review the INSERTs, then copy them or append them to your editor.",
    });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output);
      toast({ title: "Copied to clipboard" });
    } catch {
      toast({ title: "Copy failed", description: "Select the text and copy manually." });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Table2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
            Schema designer
          </DialogTitle>
          <DialogDescription>
            Paste CREATE TABLE DDL, then generate realistic sample rows. Foreign keys are
            detected and filled with valid values from the referenced table.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="schema-ddl" className="text-xs text-zinc-600 dark:text-zinc-300">
              Schema (CREATE TABLE statements)
            </Label>
            <Textarea
              id="schema-ddl"
              value={ddl}
              onChange={(e) => setDdl(e.target.value)}
              rows={6}
              spellCheck={false}
              className="font-mono text-xs"
              placeholder={"CREATE TABLE users (\n  id INT PRIMARY KEY,\n  name TEXT,\n  email TEXT\n);"}
              aria-label="CREATE TABLE DDL to generate data for"
            />
          </div>

          <div className="flex items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="schema-rows" className="text-xs text-zinc-600 dark:text-zinc-300">
                Rows per table
              </Label>
              <Input
                id="schema-rows"
                type="number"
                min={1}
                max={50}
                value={rows}
                onChange={(e) => setRows(Math.min(50, Math.max(1, Number(e.target.value) || 1)))}
                className="h-9 w-24 font-mono text-xs"
                aria-label="Rows per table"
              />
            </div>
            <Button
              onClick={generate}
              disabled={!ddl.trim()}
              className="h-9 bg-emerald-600 text-white hover:bg-emerald-700"
              aria-label="Generate sample INSERT statements"
            >
              <Wand2 className="h-4 w-4" aria-hidden />
              Generate INSERTs
            </Button>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="schema-output" className="text-xs text-zinc-600 dark:text-zinc-300">
              Generated INSERTs
            </Label>
            <Textarea
              id="schema-output"
              readOnly
              value={output}
              rows={8}
              spellCheck={false}
              placeholder="Click Generate INSERTs — the statements appear here."
              className="max-h-56 resize-none overflow-y-auto font-mono text-xs fc-scroll"
              aria-label="Generated INSERT statements"
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={copy} disabled={!output} aria-label="Copy generated INSERTs">
            <ClipboardCopy className="h-4 w-4" aria-hidden />
            Copy
          </Button>
          <Button
            onClick={() => {
              onInsert(output);
              onOpenChange(false);
            }}
            disabled={!output}
            className="bg-emerald-600 text-white hover:bg-emerald-700"
            aria-label="Append generated INSERTs to the editor"
          >
            <ArrowDownToLine className="h-4 w-4" aria-hidden />
            Insert into editor
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
