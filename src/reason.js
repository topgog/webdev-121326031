// The reason in an error, for a log line or a sentence. When nothing answers on either IPv6 or IPv4, Node throws an
// AggregateError whose own message is empty (the reasons are inside it), and "cannot be reached: " says nothing.
function describeError(error) {
  if (error?.message) return error.message;
  const inner = Array.isArray(error?.errors) ? error.errors.map((one) => one?.message).filter(Boolean) : [];
  if (inner.length > 0) return [...new Set(inner)].join('; ');
  return error?.code ?? error?.name ?? 'no reason was given';
}

module.exports = { describeError };
