import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

export class PageErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="min-h-screen flex items-center justify-center bg-background p-6 text-foreground">
        <div role="alert" className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-6">
          <h1 className="text-xl font-bold">This page couldn’t load</h1>
          <p className="text-base">Check your connection, then reload to get the latest version. Reloading does not delete your saved chats.</p>
          <Button onClick={() => window.location.reload()}>Reload page</Button>
        </div>
      </main>
    );
  }
}