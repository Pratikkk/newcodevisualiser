"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  ACHIEVEMENTS,
  levelForXp,
  type LearningState,
} from "@/lib/learning";
import {
  Flame,
  Trophy,
  Footprints,
  Flag,
  Gem,
  ClipboardCheck,
  Languages,
  Database,
  Octagon,
  CalendarCheck,
  Layers,
  Target,
  BarChart3,
  Sparkles,
  Play,
  CheckCircle2,
  Lock,
  Zap,
  Medal,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  footprints: Footprints,
  flag: Flag,
  flame: Flame,
  gem: Gem,
  "clipboard-check": ClipboardCheck,
  languages: Languages,
  database: Database,
  octagon: Octagon,
  "calendar-check": CalendarCheck,
  layers: Layers,
  target: Target,
  trophy: Trophy,
  medal: Medal,
};

interface ChallengeInfo {
  title: string;
  language: string;
  done: boolean;
  loaded: boolean;
}

interface Props {
  learning: LearningState;
  challenge?: ChallengeInfo;
  onLoadChallenge: () => void;
}

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="rounded-lg border border-zinc-100 bg-zinc-50 p-2 text-center">
      <div className="font-mono text-base font-semibold text-zinc-800">{value}</div>
      <div className="text-[10px] leading-tight text-zinc-500">{label}</div>
    </div>
  );
}

export function ProgressPanel({ learning, challenge, onLoadChallenge }: Props) {
  const lvl = levelForXp(learning.xp);
  const pct = Math.min(100, Math.round((lvl.into / lvl.need) * 100));
  const unlockedCount = Object.keys(learning.achievements).length;
  const todayDone = challenge?.done ?? false;

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="space-y-3 p-1">
        {/* level + xp */}
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm">
              <span className="text-[9px] font-medium uppercase leading-none tracking-wide text-emerald-100">lvl</span>
              <span className="font-mono text-lg font-bold leading-none">{lvl.level}</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold text-emerald-900">{lvl.title}</span>
                <span className="font-mono text-xs text-emerald-700">{learning.xp} XP</span>
              </div>
              <div
                className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-emerald-100"
                role="progressbar"
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Level ${lvl.level} progress`}
              >
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="mt-1 text-[10px] text-emerald-700/80">
                {lvl.into}/{lvl.need} XP to level {lvl.level + 1}
              </p>
            </div>
          </div>
        </div>

        {/* streak */}
        <div className="flex items-center gap-3 rounded-lg border border-zinc-200 bg-white p-3">
          <Flame
            className={`h-6 w-6 shrink-0 ${learning.streakDays > 0 ? "text-amber-500" : "text-zinc-300"}`}
            aria-hidden
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-zinc-800">
              {learning.streakDays > 0
                ? `${learning.streakDays}-day streak`
                : "No streak yet"}
            </p>
            <p className="text-[11px] text-zinc-500">
              {learning.streakDays > 0
                ? "Keep visualizing code every day to grow it."
                : "Visualize any program today to start a streak."}
            </p>
          </div>
          <Badge variant="outline" className="shrink-0 border-amber-300 text-amber-700">
            <Zap className="h-3 w-3" />
            {unlockedCount}/{ACHIEVEMENTS.length} badges
          </Badge>
        </div>

        {/* daily challenge */}
        <div className="rounded-lg border border-zinc-200 bg-white p-3">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 shrink-0 text-emerald-600" />
            <span className="text-sm font-semibold text-zinc-800">Daily challenge</span>
            {todayDone && (
              <Badge variant="outline" className="ml-auto border-emerald-300 text-emerald-700">
                <CheckCircle2 className="h-3 w-3" />
                done
              </Badge>
            )}
          </div>
          {challenge ? (
            <>
              <p className="mt-2 text-[11px] text-zinc-500">
                Featured program for today — visualize it and step all the way to the
                final step to earn <span className="font-medium text-emerald-700">+30 XP</span>.
              </p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-zinc-700">{challenge.title}</p>
                  <p className="text-[10px] uppercase tracking-wide text-zinc-400">{challenge.language}</p>
                </div>
                <Button
                  size="sm"
                  variant={challenge.loaded ? "outline" : "default"}
                  className={`h-8 shrink-0 ${challenge.loaded ? "border-zinc-300 text-zinc-600" : "bg-emerald-600 text-white hover:bg-emerald-700"}`}
                  onClick={onLoadChallenge}
                >
                  {challenge.loaded ? (
                    <>
                      <Play className="mr-1.5 h-3.5 w-3.5" />
                      Reopen
                    </>
                  ) : (
                    "Load"
                  )}
                </Button>
              </div>
            </>
          ) : (
            <p className="mt-2 text-[11px] text-zinc-400">Loading today&apos;s challenge...</p>
          )}
        </div>

        {/* stats */}
        <div className="rounded-lg border border-zinc-200 bg-white p-3">
          <div className="mb-2 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span className="text-sm font-semibold text-zinc-800">Your stats</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Stat value={learning.stats.visualizations} label="programs visualized" />
            <Stat value={learning.stats.completedRuns} label="runs completed" />
            <Stat value={learning.stats.predictions} label="predictions made" />
            <Stat value={learning.stats.bestPredStreak} label="best prediction streak" />
            <Stat value={learning.stats.quizzes} label="quizzes taken" />
            <Stat value={learning.stats.quizPerfects} label="perfect quizzes" />
            <Stat value={learning.stats.languages.length} label="languages tried" />
            <Stat value={learning.stats.breakpoints} label="breakpoints set" />
            <Stat value={learning.stats.dailyCompleted.length} label="challenges done" />
          </div>
        </div>

        {/* achievements */}
        <div className="rounded-lg border border-zinc-200 bg-white p-3">
          <div className="mb-2 flex items-center gap-2">
            <Trophy className="h-4 w-4 shrink-0 text-emerald-600" />
            <span className="text-sm font-semibold text-zinc-800">Achievements</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {ACHIEVEMENTS.map((a) => {
              const unlockedAt = learning.achievements[a.id];
              const Icon = ICONS[a.icon] ?? Sparkles;
              return (
                <div
                  key={a.id}
                  className={`flex items-start gap-2.5 rounded-lg border p-2.5 ${
                    unlockedAt
                      ? "border-emerald-200 bg-emerald-50"
                      : "border-zinc-100 bg-zinc-50"
                  }`}
                >
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                      unlockedAt ? "bg-emerald-600 text-white" : "bg-zinc-200 text-zinc-400"
                    }`}
                  >
                    {unlockedAt ? <Icon className="h-4 w-4" /> : <Lock className="h-3.5 w-3.5" />}
                  </div>
                  <div className="min-w-0">
                    <p className={`truncate text-xs font-semibold ${unlockedAt ? "text-emerald-900" : "text-zinc-500"}`}>
                      {a.title}
                    </p>
                    <p className={`text-[10px] leading-snug ${unlockedAt ? "text-emerald-700/80" : "text-zinc-400"}`}>
                      {a.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </ScrollArea>
  );
}
