// Every command request says what the assistant is doing and why; the owner
// decides with it, and the broker refuses a request without it.
export const REQUEST_CONTEXT = {
  context: {
    type: "string",
    minLength: 10,
    maxLength: 400,
    description:
      "Required. What you are working on overall: the user's goal in one or two plain sentences. Shown to the owner as untrusted text.",
  },
  purpose: {
    type: "string",
    minLength: 10,
    maxLength: 500,
    description:
      "Required. Why this command: what it should show or change, and how that moves the work forward. Shown to the owner as untrusted text.",
  },
  narrative: {
    type: "string",
    maxLength: 600,
    description: "Optional extra notes for the owner, shown as untrusted text.",
  },
} as const;
