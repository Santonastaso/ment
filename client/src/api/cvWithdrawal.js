import { ApiError } from '../lib/apiError.mjs';
import { ok } from './result.js';

export async function withdrawCvConsent(invokeUserFunction, edgeFunctionError) {
  const { data, error } = await invokeUserFunction('withdraw-cv-consent', {});
  if (error || data?.error) throw await edgeFunctionError(error, data, 'cv_withdrawal_unavailable');
  if (data?.cleanup_complete !== true) throw new ApiError('cv_upload_cleanup_pending', 503);
  return ok(data);
}
