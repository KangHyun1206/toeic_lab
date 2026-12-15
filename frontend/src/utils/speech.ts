/** Web Speech API wrapper — uses only voices installed locally (no network). */
export function speechSupported() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function englishVoices(): SpeechSynthesisVoice[] {
  if (!speechSupported()) return [];
  return window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en") && v.localService);
}

export function speak(text: string, opts: { rate?: number; voice?: string | null } = {}) {
  if (!speechSupported()) return false;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  u.rate = opts.rate ?? 0.9;
  const voices = englishVoices();
  const v = voices.find((x) => x.name === opts.voice) ?? voices.find((x) => x.lang === "en-US") ?? voices[0];
  if (v) u.voice = v;
  synth.speak(u);
  return true;
}
