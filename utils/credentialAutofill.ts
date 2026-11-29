/** These fields collect application data rather than website login credentials. */
export const disableCredentialAutofill = {
  autoComplete: 'off',
  'data-1p-ignore': true,
  'data-lpignore': 'true',
  'data-bwignore': true,
} as const;
