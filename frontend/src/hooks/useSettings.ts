import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import type { AppSettings } from "@/types";

export const DEFAULT_SETTINGS: AppSettings = {
  target_words: 3000,
  daily_new_words: 100,
  batch_size: 20,
  default_question_count: 20,
  en_ko_ratio: 50,
  target_accuracy: 90,
  review_offsets: [1, 3, 7, 14, 30],
  speech_rate: 0.9,
  speech_voice: null,
  theme: "system",
};

export function useSettings() {
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api.get<AppSettings>("/api/settings"), staleTime: 60_000 });
  return { settings: q.data ?? DEFAULT_SETTINGS, loaded: !!q.data, query: q };
}
