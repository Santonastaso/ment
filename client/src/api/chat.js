import { ApiError } from '../lib/apiError.mjs';
import { chatCommands } from '../lib/chatCommands.ts';
import { ok } from './result.js';

export function createChatApi(db) {
  async function run({ rpc, args, failure, conflict = undefined }) {
    const { data, error } = await db.rpc(rpc, args);
    if (error) throw new ApiError(error.message, conflict && error.message === conflict.code ? conflict.status : failure);
    return data;
  }

  return {
    async history(collection, id, before) {
      const page = await run(chatCommands.history(collection, id, before));
      return ok(page || { messages: [], hasMore: false });
    },
    async send(collection, id, message) {
      return ok(await run(chatCommands.send(collection, id, message)), 201);
    },
    async read(collection, id, messageId) {
      if (!messageId) return ok({ id, read: false });
      await run(chatCommands.read(collection, id, messageId));
      return ok({ id, read: true });
    },
    async edit(collection, id, messageId, message) {
      return ok(await run(chatCommands.edit(collection, id, messageId, message)));
    },
    async unsend(collection, id, messageId) {
      return ok(await run(chatCommands.unsend(collection, id, messageId)));
    },
  };
}
