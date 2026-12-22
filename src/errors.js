export function isQuotaError(text) {
  // Quota exhaustion and temporary provider overload (503 "high demand") are not the file's fault: wait and retry.
  return /quota|RESOURCE_EXHAUSTED|rate.?limit|\b429\b|too many requests|\b503\b|UNAVAILABLE|high demand|overloaded/i.test(text ?? "");
}
