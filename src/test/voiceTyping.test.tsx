import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatComposer } from "@/components/chat/ChatComposer";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn() } }));

class FakeRecognition {
  static sessions: FakeRecognition[] = [];
  continuous = false;
  interimResults = true;
  lang = "en-US";
  onstart: (() => void) | null = null;
  onspeechstart: (() => void) | null = null;
  onspeechend: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onresult: ((event: any) => void) | null = null;
  constructor() { FakeRecognition.sessions.push(this); }
  start() { this.onstart?.(); }
  stop() { this.onend?.(); }
  abort() { this.onend?.(); }
  say(transcript: string) { this.onresult?.({ results: [[{ transcript }]] }); }
}
const props = { variant: "desktop" as const, loading: false, hasPendingImages: false, draftKey: "voice-test", onSend: vi.fn(), onPickImage: vi.fn() };
const session = () => FakeRecognition.sessions[FakeRecognition.sessions.length - 1];

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  FakeRecognition.sessions = [];
  Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: FakeRecognition });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("voice typing", () => {
  it.each(["desktop", "mobile"] as const)("shows listening and preserves spoken words on Stop on %s", (variant) => {
    render(<ChatComposer {...props} variant={variant} />);
    fireEvent.click(screen.getByRole("button", { name: "Start voice typing" }));
    expect(screen.getByRole("status")).toHaveTextContent("Microphone listening");
    act(() => { session().say("Please help with my message"); vi.advanceTimersByTime(3000); });
    expect(screen.getByRole("timer")).toHaveTextContent("00:03");
    fireEvent.click(screen.getByRole("button", { name: "Stop voice typing" }));
    expect(screen.getByRole("status")).toHaveTextContent("Microphone stopped");
    expect(screen.getByRole("textbox")).toHaveValue("Please help with my message");
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByRole("timer")).toHaveTextContent("00:03");
  });

  it("pauses the timer and resumes without losing text", () => {
    render(<ChatComposer {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Start voice typing" }));
    act(() => { session().say("First words"); vi.advanceTimersByTime(2000); });
    fireEvent.click(screen.getByRole("button", { name: "Pause voice typing" }));
    expect(screen.getByRole("status")).toHaveTextContent("Microphone paused");
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByRole("timer")).toHaveTextContent("00:02");
    fireEvent.click(screen.getByRole("button", { name: "Resume voice typing" }));
    act(() => { session().say("next words"); vi.advanceTimersByTime(1000); });
    expect(screen.getByRole("textbox")).toHaveValue("First words next words");
    expect(screen.getByRole("timer")).toHaveTextContent("00:03");
  });

  it("reconnects after a browser interruption but never after Stop", () => {
    render(<ChatComposer {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Start voice typing" }));
    act(() => { session().say("Keep this"); session().onend?.(); });
    expect(screen.getByRole("status")).toHaveTextContent("Microphone paused");
    act(() => vi.advanceTimersByTime(300));
    expect(FakeRecognition.sessions).toHaveLength(2);
    expect(screen.getByRole("status")).toHaveTextContent("Microphone listening");
    act(() => session().say("and this"));
    fireEvent.click(screen.getByRole("button", { name: "Stop voice typing" }));
    act(() => vi.advanceTimersByTime(1000));
    expect(FakeRecognition.sessions).toHaveLength(2);
    expect(screen.getByRole("textbox")).toHaveValue("Keep this and this");
  });

  it("ignores callbacks from a previous conversation", () => {
    const view = render(<ChatComposer {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Start voice typing" }));
    const old = session();
    act(() => old.say("Private draft"));
    view.rerender(<ChatComposer {...props} draftKey="another-chat" />);
    act(() => { old.say("must not appear"); old.onend?.(); vi.advanceTimersByTime(1000); });
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(localStorage.getItem("voice-test")).toBe("Private draft");
    expect(FakeRecognition.sessions).toHaveLength(1);
  });
});