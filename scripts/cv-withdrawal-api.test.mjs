import test from 'node:test';
import assert from 'node:assert/strict';
import { withdrawCvConsent } from '../client/src/api/cvWithdrawal.js';
import { ApiError } from '../client/src/lib/apiError.mjs';

const request = result => withdrawCvConsent(async (name, body) => {
  assert.equal(name, 'withdraw-cv-consent');
  assert.deepEqual(body, {});
  return result;
}, async (_error, data, fallback) => new ApiError(data?.error || fallback, 503));

test('CV API exposes success only with explicit completed cleanup', async () => {
  assert.deepEqual(await request({ data: { withdrawn: 0, cleanup_complete: true } }), { data: { withdrawn: 0, cleanup_complete: true }, status: 200 });
  for (const data of [null, {}, { withdrawn: 1 }, { withdrawn: 1, cleanup_complete: false }]) {
    await assert.rejects(request({ data }), error => error.response.status === 503 && error.message === 'cv_upload_cleanup_pending');
  }
});

test('CV API preserves retryable partial failure instead of presenting permission withdrawal as success', async () => {
  await assert.rejects(request({ error: {}, data: { error: 'cv_upload_cleanup_pending', withdrawn: 1, cleanup_complete: false } }), /cv_upload_cleanup_pending/);
  await assert.rejects(request({ data: { error: 'cv_withdrawal_unavailable' } }), /cv_withdrawal_unavailable/);
});
