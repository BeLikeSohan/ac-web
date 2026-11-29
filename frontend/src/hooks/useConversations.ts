import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { Channel, ChatMessage, ConversationList, OrderDraft, PlaygroundReply } from '../lib/types';

export const CONVERSATIONS_REFRESH_MS = 5_000;

export function useConversations(storeId: string, channel: '' | Channel) {
  return useQuery({
    queryKey: ['conversations', storeId, 'list', channel],
    queryFn: () => api<ConversationList>(`/api/stores/${storeId}/conversations?pageSize=100${channel ? `&channel=${channel}` : ''}`),
    refetchInterval: CONVERSATIONS_REFRESH_MS,
  });
}

export function useTranscript(storeId: string, conversationId: string | null) {
  return useQuery({
    queryKey: ['conversations', storeId, 'messages', conversationId],
    queryFn: () => api<{ items: ChatMessage[] }>(`/api/stores/${storeId}/conversations/${conversationId}/messages`),
    enabled: !!conversationId,
    refetchInterval: CONVERSATIONS_REFRESH_MS,
  });
}

export function usePlaygroundChat(storeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, text }: { sessionId: string; text: string }) =>
      api<PlaygroundReply>(`/api/stores/${storeId}/playground/chat`, { method: 'POST', body: { sessionId, text } }),
    // Keeps the playground's history list (and the Conversations page) up to date.
    onSuccess: () => qc.invalidateQueries({ queryKey: ['conversations', storeId] }),
  });
}

/** Past playground conversations, newest first. */
export function usePlaygroundSessions(storeId: string) {
  return useQuery({
    queryKey: ['conversations', storeId, 'list', 'playground'],
    queryFn: () => api<ConversationList>(`/api/stores/${storeId}/conversations?pageSize=100&channel=playground`),
  });
}

/** Everything needed to resume a playground conversation: its messages and order draft. */
export async function loadPlaygroundConversation(storeId: string, conversationId: string, sessionId: string) {
  const [transcript, draft] = await Promise.all([
    api<{ items: ChatMessage[] }>(`/api/stores/${storeId}/conversations/${conversationId}/messages`),
    api<{ draft: OrderDraft | null }>(`/api/stores/${storeId}/playground/${encodeURIComponent(sessionId)}/draft`),
  ]);
  return { messages: transcript.items, draft: draft.draft };
}
