import test from 'node:test';
import assert from 'node:assert/strict';
import { createChatApi } from '../client/src/api/chat.js';

for (const kind of ['group', 'session']) {
  const collection = kind + 's';
  const target = { ['p_' + kind + '_id']: 4 };

  test(collection + ' preserve paging, idempotency, revisions and read markers', async () => {
    const calls = [];
    const api = createChatApi({ rpc: async (name, args) => {
      calls.push([name, args]);
      return { data: null };
    } });
    assert.deepEqual((await api.history(collection, 4, '15')).data, { messages: [], hasMore: false });
    assert.equal((await api.send(collection, 4, { client_id: 'key', body: 'Hello' })).status, 201);
    assert.equal((await api.read(collection, 4, null)).data.read, false);
    assert.equal((await api.read(collection, 4, 20)).data.read, true);
    await api.edit(collection, 4, 20, { body: 'Updated', revision: 2 });
    await api.unsend(collection, 4, 20);
    const marker = { p_collection: collection, p_thread_id: 4, p_message_id: 20 };
    assert.deepEqual(calls, [
      ['my_' + kind + '_messages', { ...target, p_before: 15, ...(kind === 'group' ? { p_limit: 50 } : {}) }],
      ['send_' + kind + '_message', { ...target, p_body: 'Hello', p_client_id: 'key' }],
      ['mark_chat_read_through', marker],
      ['edit_chat_message', { ...marker, p_body: 'Updated', p_revision: 2 }],
      ['unsend_' + kind + '_message', { p_thread_id: 4, p_message_id: 20 }],
    ]);
  });

  test(collection + ' retain refusal and uncertain-send error semantics', async () => {
    const api = createChatApi({ rpc: async name => ({
      error: { message: name === 'edit_chat_message' ? 'message_unavailable' : 'not_found' },
    }) });
    const status = code => error => error.response.status === code;
    await assert.rejects(api.history(collection, 4, null), status(kind === 'group' ? 403 : 404));
    await assert.rejects(api.send(collection, 4, {}), status(kind === 'group' ? 403 : 500));
    await assert.rejects(api.edit(collection, 4, 20, {}), status(409));
    await assert.rejects(api.unsend(collection, 4, 20), status(404));
  });
}
