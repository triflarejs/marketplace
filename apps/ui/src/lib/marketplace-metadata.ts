// Marketplace metadata lists from extend.yaml. Kept in step with the API and
// Extend CLI copies; tests in each repo pin the same values.

export const CATEGORIES = [
  { value: "blocks", label: "Blocks" },
  { value: "ui", label: "UI" },
  { value: "input", label: "Input" },
  { value: "audio", label: "Audio" },
  { value: "graphics", label: "Graphics" },
  { value: "data", label: "Data" },
  { value: "network", label: "Network" },
  { value: "utility", label: "Utility" },
  { value: "game", label: "Game" },
  { value: "other", label: "Other" },
] as const

export const TARGETS = [
  { value: "turbowarp", label: "TurboWarp" },
  { value: "penguinmod", label: "PenguinMod" },
  { value: "mistwarp", label: "MistWarp" },
] as const

export function categoryLabel(value: string): string {
  return CATEGORIES.find((entry) => entry.value === value)?.label ?? value
}

export function targetLabel(value: string): string {
  return TARGETS.find((entry) => entry.value === value)?.label ?? value
}
