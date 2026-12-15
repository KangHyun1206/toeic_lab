import { Volume2 } from "lucide-react";
import { useSettings } from "@/hooks/useSettings";
import { speak, speechSupported } from "@/utils/speech";
import { Button } from "@/components/ui/button";

export function SpeakButton({ text, className }: { text: string; className?: string }) {
  const { settings } = useSettings();
  if (!speechSupported()) return null;
  return (
    <Button
      variant="ghost"
      size="icon"
      className={className ?? "h-7 w-7 text-muted-foreground"}
      aria-label={`${text} 발음 듣기`}
      title="발음 듣기"
      onClick={(e) => {
        e.stopPropagation();
        speak(text, { rate: settings.speech_rate, voice: settings.speech_voice });
      }}
    >
      <Volume2 />
    </Button>
  );
}
