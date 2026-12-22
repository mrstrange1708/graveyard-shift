export function isQuotaError(text) {
  // Quota exhaustion, temporary provider overload (503 "high demand") and stalled or reset model streams are not the
  // file's fault: wait and retry.
  return /quota|RESOURCE_EXHAUSTED|rate.?limit|\b429\b|too many requests|\b503\b|UNAVAILABLE|high demand|overloaded|stream stalled|no first byte|ECONNRESET|ETIMEDOUT|socket hang up/i.test(text ?? "");
}
