import { useRef } from "react";

// Keep retry keys for an unchanged draft even if its panel is closed. Replacing
// or clearing the immutable draft releases its keys with the old object.
const draftKeys = new WeakMap<object, Record<string, string>>();

export function useOperationKeys(draft?: object) {
  const keysRef = useRef<Record<string, string>>({});
  const keysForDraft = () => {
    if (!draft) return keysRef.current;
    let keys = draftKeys.get(draft);
    if (!keys) {
      keys = {};
      draftKeys.set(draft, keys);
    }
    return keys;
  };
  const keyFor = (prefix: string, scope: unknown) => {
    const mapKey = `${prefix}:${JSON.stringify(scope)}`;
    const keys = keysForDraft();
    keys[mapKey] ??= `${prefix}-${Date.now()}-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
    return keys[mapKey];
  };
  const clear = (prefix: string, scope: unknown) => {
    delete keysForDraft()[`${prefix}:${JSON.stringify(scope)}`];
  };
  return { keyFor, clear };
}
