import assert from 'node:assert/strict';
import test from 'node:test';
import { previewScenarios, testerEmailPreviews } from '../supabase/functions/_shared/tester-email-previews.mjs';

test('tester previews cover both participant views without member content', () => {
  const origin = 'https://ment-labs.com';
  const now = Date.parse('2026-12-07T12:00:00Z');
  assert.equal(testerEmailPreviews('invalid', origin, now), null);
  assert.equal(testerEmailPreviews('request', origin, now).length, 1);
  assert.equal(testerEmailPreviews('reminder', origin, now).length, 2);
  for (const scenario of Object.keys(previewScenarios)) {
    for (const preview of testerEmailPreviews(scenario, origin, now)) {
      assert.match(preview.subject, /^\[TEST · (requester|recipient)\] /);
      assert.match(preview.text, /No real meeting was changed/);
      assert.match(preview.html, /No real meeting was changed/);
      assert.match(preview.text, /https:\/\/ment-labs.com/);
      assert.doesNotMatch(preview.text, /\/c\//, 'previews must not link to a real session');
    }
  }
});
