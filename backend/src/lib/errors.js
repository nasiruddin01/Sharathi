class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Extracts a useful, token-free message from Meta, X and LinkedIn API errors. */
function describeApiError(error) {
  const data = error.response?.data;
  const detail =
    data?.error?.message ||
    data?.error_description ||
    data?.detail ||
    data?.message ||
    data?.errors?.[0]?.message ||
    (typeof data?.error === "string" ? data.error : null);
  const status = error.response?.status;
  return [status && `HTTP ${status}`, detail || error.message].filter(Boolean).join(": ");
}

module.exports = { HttpError, describeApiError };
