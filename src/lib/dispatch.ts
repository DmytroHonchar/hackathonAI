import { api, ApiError } from './api';
import type { DispatchResponse } from './types';

export { ApiError as DispatchError };

/** Sends one user message to the concierge. The server loads earlier turns from the chat itself. */
export function callDispatch(message: string, sessionId: string, userLocation?: { lat: number; lng: number }) {
  return api<DispatchResponse>('/chat', { body: { message, session_id: sessionId, user_location: userLocation } });
}
