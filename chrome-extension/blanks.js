// The blanks a prompt asks for, in the picker and the side panel, by the Command Deck's rule: a choice
// starts on its first option, and any other blank with no default must be filled.
globalThis.PromptProBlanks = {
  startValue(spec) {
    return spec?.default_value || spec?.defaultValue || spec?.options?.[0] || '';
  },
  /** Marks a field that may not stay empty: its blank has no default. */
  setUp(input, spec) {
    input.required = !(spec?.default_value ?? spec?.defaultValue);
    input.addEventListener('input', () => input.setCustomValidity(''));
  },
  /** Whether every field that must be filled is; if not, the first empty one is focused and says so. */
  filled(inputs) {
    for (const input of inputs) {
      const empty = input.required && !input.value.trim();
      input.setCustomValidity(empty ? 'Fill in this blank first.' : '');
      if (empty) {
        input.focus();
        input.reportValidity();
        return false;
      }
    }
    return true;
  }
};
