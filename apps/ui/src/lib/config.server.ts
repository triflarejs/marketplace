// The web frontend reads the same config.yaml the rest of the instance does,
// not environment variables. The loader is TypeScript that Node 26 runs directly,
// so the custom server entry point can read the listen port without a build step.
export {
  DEFAULTS,
  ONBOARDING_FIELDS,
  applyOnboarding,
  configStorage,
  getConfig,
  loadConfig,
  onboardingStatus,
  publicApiUrl,
  reloadConfig,
  setConfig,
} from "../../config.ts"

export type {
  ConfigStorage,
  OnboardingField,
  OnboardingStatus,
  UiConfig,
} from "../../config.ts"
