// One-use confirmation bound to the exact state the operator reviewed.
export function createConfirmationGate<T>() {
  let pending: { value: T; context: string } | null = null;
  return {
    request(value: T, context: string) { pending = { value, context }; },
    cancel() { pending = null; },
    take(context: string): T | null {
      const ticket = pending;
      pending = null; // Consume before dispatch or any await; no double-submit.
      return ticket?.context === context ? ticket.value : null;
    },
  };
}
