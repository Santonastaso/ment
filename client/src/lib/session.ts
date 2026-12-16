// Fields consumed by the viewer-specific lifecycle and inbox selectors.
// Legacy payloads omit conversation_archived and remain separate threads.
export interface Session {
  id: number;
  mentor_id: string;
  mentor?: { mentorship_available?: boolean } | null;
  mentee?: { mentorship_available?: boolean } | null;
  mentee_id: string;
  status: 'pending' | 'scheduled' | 'completed' | 'cancelled' | 'declined';
  isMentor: boolean;
  isMentee: boolean;
  viewer_completed: boolean;
  mentor_completed_at?: string | null;
  mentee_completed_at?: string | null;
  scheduled_at?: string | null;
  proposed_time_at?: string | null;
  proposed_time_by?: string | null;
  request_expires_at?: string | null;
  expired_at?: string | null;
  duration_minutes?: number | null;
  conversation_archived?: boolean;
  last_activity_at?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface Group {
  id: number;
  latest_message_at?: string | null;
  created_at: string;
}

export type InboxState = 'needs' | 'waiting' | 'scheduled' | 'past' | 'closed';
