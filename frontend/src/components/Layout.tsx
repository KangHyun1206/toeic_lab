import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  ChartColumn,
  LayoutDashboard,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  PencilLine,
  RotateCcw,
  Settings,
} from "lucide-react";
import { useState } from "react";
import { NavLink, Outlet } from "react-router";
import { useApplyTheme } from "@/hooks/useTheme";
import { useSettings } from "@/hooks/useSettings";
import { api } from "@/services/api";
import type { TestSessionBrief } from "@/types";
import { cn, storage } from "@/utils";

const NAV = [
  { to: "/", label: "대시보드", icon: LayoutDashboard, end: true },
  { to: "/study", label: "어휘 학습", icon: BookOpen },
  { to: "/tests", label: "어휘 테스트", icon: PencilLine },
  { to: "/reviews", label: "복습 센터", icon: RotateCcw },
  { to: "/words", label: "전체 단어장", icon: Library },
  { to: "/stats", label: "학습 통계", icon: ChartColumn },
  { to: "/settings", label: "설정", icon: Settings },
];

export function Layout() {
  const [collapsed, setCollapsed] = useState(() => storage.get("toeiclab.sidebar", false));
  const { settings, loaded } = useSettings();
  useApplyTheme(loaded ? settings.theme : undefined);
  const inProgress = useQuery({
    queryKey: ["tests", "in_progress"],
    queryFn: () => api.get<{ items: TestSessionBrief[] }>("/api/tests", { status: "in_progress", limit: 5 }),
  });
  const toggle = () => {
    setCollapsed((c) => {
      storage.set("toeiclab.sidebar", !c);
      return !c;
    });
  };
  const running = inProgress.data?.items ?? [];

  return (
    <div className="flex min-h-screen">
      <aside
        className={cn(
          "sticky top-0 flex h-screen shrink-0 flex-col border-r border-border bg-surface transition-[width]",
          collapsed ? "w-14" : "w-56",
        )}
      >
        <div className={cn("flex h-14 items-center border-b border-border", collapsed ? "justify-center" : "justify-between px-4")}>
          {!collapsed && (
            <span className="flex items-center gap-2 text-[15px] font-semibold">
              <span className="grid size-6 place-items-center rounded bg-primary text-[11px] font-bold text-white">TL</span>
              TOEIC Lab
            </span>
          )}
          <button
            onClick={toggle}
            className="rounded p-1.5 text-muted-foreground hover:bg-muted"
            aria-label={collapsed ? "사이드바 펼치기" : "사이드바 접기"}
            title={collapsed ? "사이드바 펼치기" : "사이드바 접기"}
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 p-2" aria-label="주 메뉴">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              title={collapsed ? label : undefined}
              className={({ isActive }) =>
                cn(
                  "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] text-muted-foreground hover:bg-muted hover:text-foreground",
                  isActive && "bg-primary-soft font-medium text-primary hover:bg-primary-soft hover:text-primary",
                  collapsed && "justify-center px-0",
                )
              }
            >
              <Icon className="size-4 shrink-0" />
              {!collapsed && label}
            </NavLink>
          ))}
        </nav>
        {!collapsed && running.length > 0 && (
          <div className="m-2 rounded-md border border-border bg-background p-2.5">
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">진행 중인 테스트</p>
            {running.slice(0, 3).map((t) => (
              <NavLink key={t.id} to={`/tests/${t.id}`} className="block truncate rounded px-1 py-0.5 text-xs text-primary hover:bg-muted">
                #{t.id} {t.scope_label} ({t.answered}/{t.total_questions})
              </NavLink>
            ))}
          </div>
        )}
        {!collapsed && <div className="px-4 py-3 text-[11px] text-muted-foreground">로컬 전용 · 127.0.0.1</div>}
      </aside>
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-[1400px] px-8 py-7">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
