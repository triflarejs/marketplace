export const DEFAULT_TRIGGER_TIMEOUT_MS = 15_000;
export const MAX_TRIGGER_TIMEOUT_MS = 60_000;
export const MIN_TRIGGER_TIMEOUT_MS = 1_000;

const INPUT_TYPES = new Set(['text', 'textarea', 'email', 'url', 'number', 'boolean', 'select']);
const TRIGGER_ID = /^[a-z][a-z0-9-]*$/;
const INPUT_KEY = /^[a-zA-Z][a-zA-Z0-9]*$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class TriggerInputError extends Error {
  errors: { field: string; message: string }[];

  constructor(errors: { field: string; message: string }[]) {
    super(errors.map((error) => `${error.field}: ${error.message}`).join('\n'));
    this.name = 'TriggerInputError';
    this.errors = errors;
  }
}

// A trigger definition is fixed code, like a driver descriptor. Checking it
// when the descriptor registers means a malformed trigger fails at startup,
// not on the first click in the admin UI.
export function normalizeTriggerDefinitions(triggers: any, driverLabel = 'driver') {
  if (triggers === undefined || triggers === null) return [];
  if (!Array.isArray(triggers)) {
    throw new Error(`driver "${driverLabel}" triggers must be an array`);
  }
  const seen = new Set<string>();
  return triggers.map((trigger) => {
    if (!trigger || typeof trigger !== 'object') {
      throw new Error(`driver "${driverLabel}" has an invalid trigger`);
    }
    if (typeof trigger.id !== 'string' || !TRIGGER_ID.test(trigger.id)) {
      throw new Error(`driver "${driverLabel}" has a trigger with an invalid id`);
    }
    if (seen.has(trigger.id)) {
      throw new Error(`driver "${driverLabel}" has a duplicate trigger "${trigger.id}"`);
    }
    seen.add(trigger.id);
    if (typeof trigger.label !== 'string' || trigger.label.trim() === '') {
      throw new Error(`trigger "${driverLabel}.${trigger.id}" needs a label`);
    }
    if (typeof trigger.run !== 'function') {
      throw new Error(`trigger "${driverLabel}.${trigger.id}" has no run()`);
    }
    if (
      trigger.timeoutMs !== undefined &&
      (!Number.isFinite(trigger.timeoutMs) || trigger.timeoutMs < MIN_TRIGGER_TIMEOUT_MS)
    ) {
      throw new Error(`trigger "${driverLabel}.${trigger.id}" has an invalid timeout`);
    }
    const inputs = trigger.input ?? [];
    if (!Array.isArray(inputs)) {
      throw new Error(`trigger "${driverLabel}.${trigger.id}" input must be an array`);
    }
    const fields = new Set<string>();
    const input = inputs.map((field) => {
      if (!field || typeof field !== 'object') {
        throw new Error(`trigger "${driverLabel}.${trigger.id}" has an invalid input field`);
      }
      if (typeof field.key !== 'string' || !INPUT_KEY.test(field.key)) {
        throw new Error(`trigger "${driverLabel}.${trigger.id}" has an input with an invalid key`);
      }
      if (fields.has(field.key)) {
        throw new Error(
          `trigger "${driverLabel}.${trigger.id}" has duplicate input "${field.key}"`,
        );
      }
      fields.add(field.key);
      if (!INPUT_TYPES.has(field.type)) {
        throw new Error(
          `trigger "${driverLabel}.${trigger.id}" input "${field.key}" has an invalid type`,
        );
      }
      if (typeof field.label !== 'string' || field.label.trim() === '') {
        throw new Error(
          `trigger "${driverLabel}.${trigger.id}" input "${field.key}" needs a label`,
        );
      }
      if (field.type === 'select') {
        if (!Array.isArray(field.options) || field.options.length === 0) {
          throw new Error(
            `trigger "${driverLabel}.${trigger.id}" input "${field.key}" needs options`,
          );
        }
        for (const option of field.options) {
          if (!option || typeof option.value !== 'string' || typeof option.label !== 'string') {
            throw new Error(
              `trigger "${driverLabel}.${trigger.id}" input "${field.key}" has an invalid option`,
            );
          }
        }
      }
      return {
        key: field.key,
        label: field.label,
        type: field.type,
        ...(field.required === true ? { required: true } : {}),
        ...(field.default !== undefined ? { default: field.default } : {}),
        ...(typeof field.placeholder === 'string' ? { placeholder: field.placeholder } : {}),
        ...(typeof field.help === 'string' ? { help: field.help } : {}),
        ...(field.type === 'select'
          ? {
              options: field.options.map((option) => ({
                value: option.value,
                label: option.label,
              })),
            }
          : {}),
      };
    });
    return {
      id: trigger.id,
      label: trigger.label,
      ...(typeof trigger.description === 'string' ? { description: trigger.description } : {}),
      ...(trigger.confirm === true ? { confirm: true } : {}),
      ...(trigger.timeoutMs !== undefined
        ? {
            timeoutMs: Math.min(
              MAX_TRIGGER_TIMEOUT_MS,
              Math.max(MIN_TRIGGER_TIMEOUT_MS, Math.round(trigger.timeoutMs)),
            ),
          }
        : {}),
      input,
      run: trigger.run,
    };
  });
}

// What the catalog publishes: metadata only. The handler stays in the process.
export function triggerMetadata(trigger: any) {
  return {
    id: trigger.id,
    label: trigger.label,
    ...(trigger.description ? { description: trigger.description } : {}),
    ...(trigger.confirm === true ? { confirm: true } : {}),
    ...(trigger.timeoutMs !== undefined ? { timeoutMs: trigger.timeoutMs } : {}),
    input: trigger.input ?? [],
  };
}

function isHttpUrl(value: string) {
  const parsed = URL.parse(value);
  if (!parsed) return false;
  return parsed.protocol === 'https:' || parsed.protocol === 'http:';
}

export function validateTriggerInput(fields: any[] = [], raw: unknown) {
  const errors: { field: string; message: string }[] = [];
  const source = raw === undefined || raw === null ? {} : raw;
  if (typeof source !== 'object' || Array.isArray(source)) {
    throw new TriggerInputError([{ field: 'input', message: 'Must be an object.' }]);
  }
  const known = new Set(fields.map((field) => field.key));
  for (const key of Object.keys(source)) {
    if (!known.has(key)) {
      errors.push({ field: key, message: 'Unknown input field.' });
    }
  }
  const input: Record<string, any> = {};
  for (const field of fields) {
    let value = (source as Record<string, unknown>)[field.key];
    if (value === undefined || value === null) {
      value = field.default;
    }
    if (field.type === 'boolean') {
      if (value === undefined) {
        input[field.key] = false;
        continue;
      }
      if (typeof value !== 'boolean') {
        errors.push({ field: field.key, message: 'Must be true or false.' });
        continue;
      }
      input[field.key] = value;
      continue;
    }
    if (field.type === 'number') {
      if (value === undefined || value === '') {
        if (field.required) errors.push({ field: field.key, message: 'A value is required.' });
        continue;
      }
      const number = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(number)) {
        errors.push({ field: field.key, message: 'Must be a number.' });
        continue;
      }
      input[field.key] = number;
      continue;
    }
    if (value === undefined) value = '';
    if (typeof value !== 'string') {
      errors.push({ field: field.key, message: 'Must be text.' });
      continue;
    }
    const text = value.trim();
    if (text === '') {
      if (field.required) errors.push({ field: field.key, message: 'A value is required.' });
      input[field.key] = '';
      continue;
    }
    if (field.type === 'email' && !EMAIL.test(text)) {
      errors.push({ field: field.key, message: 'Must be an email address.' });
      continue;
    }
    if (field.type === 'url' && !isHttpUrl(text)) {
      errors.push({ field: field.key, message: 'Must be an http or https URL.' });
      continue;
    }
    if (field.type === 'select') {
      const allowed = (field.options ?? []).some((option) => option.value === text);
      if (!allowed) {
        errors.push({ field: field.key, message: 'Choose one of the available options.' });
        continue;
      }
    }
    input[field.key] = text;
  }
  return { input, errors };
}

export function runWithTimeout<T>(
  work: Promise<T> | T,
  timeoutMs: number,
  label: string,
): Promise<T> {
  const ms = Math.min(MAX_TRIGGER_TIMEOUT_MS, Math.max(MIN_TRIGGER_TIMEOUT_MS, timeoutMs));
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    Promise.resolve(work),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`${label} did not finish within ${ms}ms.`));
      }, ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}
