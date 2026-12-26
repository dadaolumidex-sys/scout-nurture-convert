import { useEffect, useMemo, useState } from "react";
import { Conversation } from "@/hooks/useChatHistory";
import { MessageSquare, Trash2, Plus, Pencil, Check, X, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Props = {
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  searchConversationIds: (query: string) => Promise<string[]>;
  isMobile?: boolean;
};

export function ChatHistoryPanel({ conversations, activeId, onSelect, onNew, onDelete, onRename, searchConversationIds, isMobile }: Props) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [messageMatches, setMessageMatches] = useState<Set<string>>(new Set());

  useEffect(() => {
    const query = searchQuery.trim();
    if (query.length < 2) {
      setMessageMatches(new Set());
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchConversationIds(query).then((ids) => {
        if (!cancelled) setMessageMatches(new Set(ids));
      });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchConversationIds, searchQuery]);

  const filteredConversations = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    if (!query) return conversations;
    return conversations.filter((conversation) =>
      conversation.title.toLocaleLowerCase().includes(query) || messageMatches.has(conversation.id)
    );
  }, [conversations, messageMatches, searchQuery]);
  const [renameValue, setRenameValue] = useState("");

  const startRename = (c: Conversation, e: React.MouseEvent) => {
    e.stopPropagation();
    setRenamingId(c.id);
    setRenameValue(c.title);
  };

  const confirmRename = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (renamingId && renameValue.trim()) {
      onRename(renamingId, renameValue.trim());
    }
    setRenamingId(null);
  };

  const cancelRename = (e: React.MouseEvent) => {
    e.stopPropagation();
    setRenamingId(null);
  };

  return (
    <div className={cn(
      "flex flex-col",
      isMobile ? "w-full flex-1 min-h-0" : "w-64 shrink-0 border-r border-border bg-card"
    )}>
      <div className={cn("border-b border-border", isMobile ? "pb-2" : "p-2")}>
        <Button onClick={onNew} className="w-full gap-1.5 h-10 gradient-primary text-primary-foreground font-medium">
          <Plus className="h-4 w-4" /> New Chat
        </Button>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} className="h-8 pl-8 text-xs" placeholder="Search chats and messages" aria-label="Search chats and messages" />
        </div>
      </div>
      <ScrollArea className="flex-1">
        <ul className="space-y-0.5 list-none m-0 p-0" aria-label="Conversations">
          {conversations.length === 0 && (
            <li className="text-xs text-muted-foreground text-center py-8">No conversations yet</li>
          )}
          {conversations.length > 0 && filteredConversations.length === 0 && (
            <li className="text-xs text-muted-foreground text-center py-8">No matching chats</li>
          )}
          {filteredConversations.map((c) => (
            <li
              key={c.id}
              className={cn(
                "group flex items-center gap-2 rounded-lg px-3 py-2.5 cursor-pointer text-sm transition-colors",
                activeId === c.id ? "bg-accent text-accent-foreground" : "hover:bg-muted text-foreground"
              )}
            >
              <MessageSquare className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              {renamingId === c.id ? (
                <div className="flex-1 flex items-center gap-1" onClick={e => e.stopPropagation()}>
                  <Input
                    value={renameValue}
                    onChange={e => setRenameValue(e.target.value)}
                    className="h-6 text-xs bg-background border-border px-1.5"
                    aria-label="Rename conversation"
                    autoFocus
                    onKeyDown={e => { if (e.key === "Enter") confirmRename(e as any); if (e.key === "Escape") cancelRename(e as any); }}
                  />
                  <button onClick={confirmRename} aria-label="Save name" className="text-primary hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"><Check className="h-3.5 w-3.5" /></button>
                  <button onClick={cancelRename} aria-label="Cancel rename" className="text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"><X className="h-3.5 w-3.5" /></button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onSelect(c.id)}
                    aria-current={activeId === c.id ? "true" : undefined}
                    aria-label={`Open conversation: ${c.title}`}
                    className="truncate flex-1 text-xs text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                  >
                    {c.title}
                  </button>
                  <div className={cn(
                    "flex items-center gap-0.5 transition-opacity",
                    isMobile ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
                  )}>
                    <button onClick={(e) => startRename(c, e)} aria-label={`Rename "${c.title}"`} className="flex h-8 w-8 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded">
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button onClick={(e) => { e.stopPropagation(); onDelete(c.id); }} aria-label={`Delete "${c.title}"`} className="flex h-8 w-8 items-center justify-center text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      </ScrollArea>
    </div>
  );
}
