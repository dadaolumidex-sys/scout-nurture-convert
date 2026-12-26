import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionConstructor = new () => Recognition;

export function useVoiceTyping(draftKey: string, text: string, onText: (text: string) => void) {
  const [status, setStatus] = useState<"stopped" | "listening" | "paused">("stopped");
  const [started, setStarted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [manualPause, setManualPause] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const restart = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const paused = useRef(false);
  const currentText = useRef(text);
  const update = useRef(onText);
  const startedAt = useRef(0);
  const duration = useRef(0);
  const latest = useRef(text);
  currentText.current = text;
  update.current = onText;

  const halt = () => {
    running.current = false;
    if (restart.current) clearTimeout(restart.current);
    restart.current = null;
    const active = recognition.current;
    recognition.current = null;
    active?.abort();
  };

  useEffect(() => {
    setStatus("stopped");
    setStarted(false);
    setElapsed(0);
    setManualPause(false);
    duration.current = 0;
    paused.current = false;
    return halt;
  }, [draftKey]);

  useEffect(() => {
    if (!started || status === "stopped" || manualPause) return;
    startedAt.current = Date.now();
    const tick = () => setElapsed(Math.floor((duration.current + Date.now() - startedAt.current) / 1000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => {
      duration.current += Date.now() - startedAt.current;
      clearInterval(timer);
    };
  }, [started, status === "stopped", manualPause]);

  const beginSession = (Constructor: RecognitionConstructor) => {
    const active = new Constructor();
    const base = currentText.current.trimEnd();
    recognition.current = active;
    active.continuous = !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    active.interimResults = true;
    active.lang = navigator.language || "en-US";
    const isCurrent = () => recognition.current === active && running.current && !paused.current;
    active.onstart = active.onspeechstart = () => {
      if (isCurrent()) setStatus("listening");
    };
    active.onspeechend = () => { if (isCurrent()) setStatus("paused"); };
    active.onresult = (event) => {
      if (!isCurrent()) return;
      let spoken = "";
      for (let i = 0; i < event.results.length; i++) spoken += `${event.results[i][0]?.transcript || ""} `;
      spoken = spoken.replace(/\s+/g, " ").trim();
      latest.current = `${base}${base && spoken ? " " : ""}${spoken}`;
      currentText.current = latest.current;
      update.current(latest.current);
      setStatus("listening");
    };
    active.onerror = ({ error }) => {
      if (!isCurrent()) return;
      if (["no-speech", "aborted", "network"].includes(error)) {
        setStatus("paused");
        return;
      }
      halt();
      setStatus("stopped");
      toast.error(["not-allowed", "service-not-allowed"].includes(error)
        ? "Microphone access was blocked. Allow microphone permission and try again."
        : "Voice typing stopped. Your words are kept; try starting again.");
    };
    active.onend = () => {
      if (!isCurrent()) return;
      recognition.current = null;
      setStatus("paused");
      restart.current = setTimeout(() => {
        restart.current = null;
        if (!running.current || paused.current) return;
        try { beginSession(Constructor); } catch {
          halt();
          setStatus("stopped");
          toast.error("Microphone could not reconnect. Your words are kept; tap Start to retry.");
        }
      }, 300);
    };
    active.start();
  };

  const start = (resume = false) => {
    const speechWindow = window as typeof window & {
      SpeechRecognition?: RecognitionConstructor;
      webkitSpeechRecognition?: RecognitionConstructor;
    };
    const Constructor = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Constructor) {
      toast.error("Voice typing isn't supported in this browser. Try Chrome or Edge.");
      return;
    }
    halt();
    if (!resume) { duration.current = 0; setElapsed(0); }
    latest.current = currentText.current;
    running.current = true;
    paused.current = false;
    setManualPause(false);
    setStarted(true);
    setStatus("paused");
    try { beginSession(Constructor); } catch {
      halt();
      setStatus("stopped");
      toast.error("Voice typing couldn't start. Please try again.");
    }
  };

  const stop = () => {
    halt();
    paused.current = false;
    setManualPause(false);
    setStatus("stopped");
  };
  const pause = () => {
    halt();
    paused.current = true;
    setManualPause(true);
    setStatus("paused");
  };

  return { status, started, elapsed, manualPause, active: started && status !== "stopped", start, stop, pause };
}