import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { Channel, ChatMessage, ConversationList, PlaygroundReply } from '../lib/types';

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
  return useMutation({
    mutationFn: ({ sessionId, text }: { sessionId: string; text: string }) =>
      api<PlaygroundReply>(`/api/stores/${storeId}/playground/chat`, { method: 'POST', body: { sessionId, text } }),
  });
}
