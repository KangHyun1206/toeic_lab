import { useEffect } from "react";
import { storage } from "@/utils";

export type Theme = "system" | "light" | "dark";

export function applyTheme(theme: Theme) {
  storage.set("toeiclab.theme", theme);
  localStorage.setItem("toeiclab.theme", theme);
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

export function useApplyTheme(theme: Theme | undefined) {
  useEffect(() => {
    if (!theme) return;
    applyTheme(theme);
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const fn = () => applyTheme("system");
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, [theme]);
}
