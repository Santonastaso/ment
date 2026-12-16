type Collection = 'groups' | 'sessions';
type Send = { body: string; client_id: string };
type Edit = { body: string; revision: number };

function target(collection: Collection, id: number) {
  return collection === 'groups' ? { p_group_id: id } : { p_session_id: id };
}

export const chatCommands = {
  history(collection: Collection, id: number, before: string | null) {
    const group = collection === 'groups';
    return {
      rpc: group ? 'my_group_messages' : 'my_session_messages',
      args: { ...target(collection, id), ...(group ? { p_limit: 50 } : {}), p_before: before ? Number(before) : null },
      failure: group ? 403 : 404,
    };
  },
  send(collection: Collection, id: number, message: Send) {
    const group = collection === 'groups';
    return {
      rpc: group ? 'send_group_message' : 'send_session_message',
      args: { ...target(collection, id), p_body: message.body, p_client_id: message.client_id },
      failure: group ? 403 : 500,
    };
  },
  read(collection: Collection, id: number, messageId: number) {
    return {
      rpc: 'mark_chat_read_through',
      args: { p_collection: collection, p_thread_id: id, p_message_id: messageId },
      failure: collection === 'groups' ? 403 : 404,
    };
  },
  edit(collection: Collection, id: number, messageId: number, message: Edit) {
    return {
      rpc: 'edit_chat_message',
      args: { p_collection: collection, p_thread_id: id, p_message_id: messageId, p_body: message.body, p_revision: message.revision },
      failure: 500, conflict: { code: 'message_unavailable', status: 409 },
    };
  },
  unsend(collection: Collection, id: number, messageId: number) {
    return {
      rpc: collection === 'sessions' ? 'unsend_session_message' : 'unsend_group_message',
      args: { p_thread_id: id, p_message_id: messageId },
      failure: 500, conflict: { code: 'not_found', status: 404 },
    };
  },
};
