import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Send, ImagePlus, Mic, Square, X, Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { readDraft, writeDraft } from "@/lib/draftStorage";
import { useVoiceTyping } from "@/hooks/useVoiceTyping";

export type ChatComposerHandle = {
  setText: (text: string) => void;
  focus: () => void;
};

interface ChatComposerProps {
  variant: "mobile" | "desktop";
  loading: boolean;
  hasPendingImages: boolean;
  draftKey: string;
  onSend: (text: string) => void;
  onPickImage: () => void;
  onPasteImages?: (files: File[]) => void;
}

/**
 * Self-contained message input. It keeps the typed text in its OWN local state
 * so keystrokes never re-render the parent ChatPage (and its message list).
 * This is what keeps typing fast, especially on phones with long chats.
 */
export const ChatComposer = forwardRef<ChatComposerHandle, ChatComposerProps>(
  ({ variant, loading, hasPendingImages, draftKey, onSend, onPickImage, onPasteImages }, ref) => {
    const [text, setText] = useState("");
    const [loadedDraftKey, setLoadedDraftKey] = useState("");
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const enterDraftRef = useRef<{ value: string; start: number; end: number } | null>(null);

    // Keep one private draft per conversation. This survives navigation and a
    // browser/app restart, but is never part of the message history.
    useEffect(() => {
      setText(readDraft(draftKey));
      setLoadedDraftKey(draftKey);
    }, [draftKey]);

    useEffect(() => {
      if (loadedDraftKey === draftKey) writeDraft(draftKey, text);
    }, [draftKey, loadedDraftKey, text]);

    const updateText = (nextText: string) => {
      // Store during the input event too. On phones an app can be suspended
      // before React has a chance to run its normal save effect.
      writeDraft(draftKey, nextText);
      setText(nextText);
    };

    const voice = useVoiceTyping(draftKey, text, updateText);
    const listening = voice.active;

    useImperativeHandle(ref, () => ({
      setText: (t: string) => {
        setText(t);
        textareaRef.current?.focus();
      },
      focus: () => textareaRef.current?.focus(),
    }));

    const submit = () => {
      const trimmed = text.trim();
      if ((!trimmed && !hasPendingImages) || loading) return;
      if (listening) stopVoiceTyping();
      onSend(text);
      updateText("");
    };

    const disabled = loading || (!text.trim() && !hasPendingImages);

    const stopVoiceTyping = () => {
      voice.stop();
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    };

    const toggleVoiceTyping = () => {
      if (voice.active) stopVoiceTyping();
      else voice.start();
    };

    const voiceStatus = (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground">
        <div className="min-w-0">
          <p role="status" className="flex items-center gap-2 font-semibold">
            <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
            {voice.status === "listening" ? "Microphone listening" : voice.status === "paused" ? "Microphone paused" : "Microphone stopped"}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {voice.status === "stopped" ? "Your words stay in the box. Tap Send when ready." : voice.manualPause ? "Tap Resume to continue. Your words are kept." : voice.status === "paused" ? "Waiting for speech or reconnecting automatically…" : "Speak naturally. Tap Pause or Stop anytime."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span role="timer" aria-label="Voice typing duration" className="font-mono text-base font-semibold tabular-nums">
            {String(Math.floor(voice.elapsed / 60)).padStart(2, "0")}:{String(voice.elapsed % 60).padStart(2, "0")}
          </span>
          {voice.active && <Button type="button" variant="outline" size="sm" className="h-10 gap-1" onClick={() => voice.manualPause ? voice.start(true) : voice.pause()} aria-label={voice.manualPause ? "Resume voice typing" : "Pause voice typing"}>
            {voice.manualPause ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            {voice.manualPause ? "Resume" : "Pause"}
          </Button>}
        </div>
      </div>
    );

    // Let people paste a copied screenshot straight into the message box.
    const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      if (!onPasteImages) return;
      const files = Array.from(e.clipboardData?.files || []).filter((file) => file.type.startsWith("image/"));
      if (!files.length) return;
      e.preventDefault();
      onPasteImages(files);
    };

    const addNewLine = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      enterDraftRef.current = { value: text, start, end };
      const nextText = `${text.slice(0, start)}\n${text.slice(end)}`;
      updateText(nextText);
      window.requestAnimationFrame(() => {
        target.selectionStart = start + 1;
        target.selectionEnd = start + 1;
      });
    };

    const preserveNewLine = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key !== "Enter") return;
      const draft = enterDraftRef.current;
      enterDraftRef.current = null;
      if (!draft || text.includes("\n")) return;
      const restored = `${draft.value.slice(0, draft.start)}\n${draft.value.slice(draft.end)}`;
      updateText(restored);
    };

    if (variant === "mobile") {
      return (
        <div className="space-y-1 px-2 pt-1 pb-2">
          {voice.started && voiceStatus}
          <div className="flex items-end gap-2">
            <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 text-muted-foreground" onClick={onPickImage} type="button" aria-label="Attach image" title="Attach image">
              <ImagePlus className="h-5 w-5" />
            </Button>
            <Button
              variant={listening ? "destructive" : "ghost"}
              size={listening ? "default" : "icon"}
              className={listening ? "h-10 shrink-0 animate-pulse gap-1 px-3" : "h-10 w-10 shrink-0 text-muted-foreground"}
              onClick={toggleVoiceTyping}
              disabled={loading && !listening}
              type="button"
              aria-label={listening ? "Stop voice typing" : "Start voice typing"}
              title={listening ? "Stop voice typing" : "Voice typing"}
            >
              {listening ? <><Square className="h-3.5 w-3.5 fill-current" /><span>Stop</span></> : <Mic className="h-5 w-5" />}
            </Button>
            <div className="flex-1 relative">
              <Textarea
                ref={textareaRef}
                placeholder="Ask anything..."
                value={text}
                onChange={(e) => updateText(e.target.value)}
                onKeyDownCapture={addNewLine}
                onKeyUp={preserveNewLine}
                onPaste={handlePaste}
                className="bg-muted border-border text-foreground placeholder:text-muted-foreground resize-none min-h-[40px] max-h-[120px] text-sm rounded-2xl px-4 py-2.5 pr-10"
                rows={1}
              />
              {text && (
                <Button type="button" variant="ghost" size="icon" onClick={() => updateText("")} className="absolute right-1 bottom-1 h-8 w-8 text-muted-foreground hover:text-foreground" aria-label="Clear draft" title="Clear draft">
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
            <Button type="button" onClick={submit} disabled={disabled} className="gradient-primary text-primary-foreground h-10 w-10 p-0 rounded-full shrink-0" aria-label="Send message" title="Send message">
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-2">
        {voice.started && voiceStatus}
        <div className="flex gap-2">
        <div className="flex-1 relative">
          <Textarea
            ref={textareaRef}
            placeholder="Type your message or upload a conversation screenshot..."
            value={text}
            onChange={(e) => updateText(e.target.value)}
            onKeyDownCapture={addNewLine}
            onKeyUp={preserveNewLine}
            onPaste={handlePaste}
            className="bg-muted border-border text-foreground placeholder:text-muted-foreground resize-none pr-20 min-h-[72px]"
            rows={3}
          />
          <Button variant="ghost" size="icon" className="absolute right-1 bottom-1 h-8 w-8 text-muted-foreground hover:text-foreground" onClick={onPickImage} type="button" aria-label="Attach image">
            <ImagePlus className="h-4 w-4" />
          </Button>
          <Button
            variant={listening ? "destructive" : "ghost"}
            size="icon"
            className={`absolute right-10 bottom-1 h-8 w-8 ${listening ? "animate-pulse" : "text-muted-foreground hover:text-foreground"}`}
            onClick={toggleVoiceTyping}
            disabled={loading && !listening}
            type="button"
            aria-label={listening ? "Stop voice typing" : "Start voice typing"}
            title={listening ? "Stop voice typing" : "Voice typing"}
          >
            {listening ? <Square className="h-3.5 w-3.5 fill-current" /> : <Mic className="h-4 w-4" />}
          </Button>
          {text && (
            <Button type="button" variant="ghost" size="icon" onClick={() => updateText("")} className="absolute right-[4.5rem] bottom-1 h-8 w-8 text-muted-foreground hover:text-foreground" aria-label="Clear draft" title="Clear draft">
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
        <Button type="button" onClick={submit} disabled={disabled} className="gradient-primary text-primary-foreground self-end h-10 w-10 p-0" aria-label="Send message">
          <Send className="h-4 w-4" />
        </Button>
        </div>
      </div>
    );
  }
);

ChatComposer.displayName = "ChatComposer";
