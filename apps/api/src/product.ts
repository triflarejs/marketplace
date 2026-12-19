import { styleText } from 'node:util';
import { getProductSection, type ProductManifest, type ProductTheme } from '@triflarejs/libproduct';
import { loadOwnProductManifest } from '@triflarejs/libproduct/node';

interface ExtendSection {
  name: string;
  package: string;
  command: string;
  configFilename: string;
}

interface BrandingSection {
  colors: {
    primary: string;
    secondary: string;
    tertiary: string;
  };
}

interface SymbolsSection {
  success: string;
  error: string;
  progress: string;
  bullet: string;
}

interface DefaultsSection {
  configFilename: string;
  apiRoot: string;
  fallbackColor: string;
}

interface MarketplaceProduct extends ProductManifest {
  extend: ExtendSection;
  branding: BrandingSection;
  symbols: SymbolsSection;
  defaults: DefaultsSection;
  theme: ProductTheme;
}

const FALLBACK_EXTEND: ExtendSection = {
  name: 'Triflare Extend',
  package: '@triflarejs/extend',
  command: 'extend',
  configFilename: 'extend.yaml',
};

const FALLBACK_COLORS = {
  primary: '#FFEA35',
  secondary: '#F1C40F',
  tertiary: '#CB9E00',
};

const FALLBACK_SYMBOLS: SymbolsSection = {
  success: '✓',
  error: '✗',
  progress: '~',
  bullet: '•',
};

const FALLBACK_DEFAULTS: DefaultsSection = {
  configFilename: 'config.yaml',
  apiRoot: '/v1',
  fallbackColor: '#0070F3',
};

const { manifest } = await loadOwnProductManifest(import.meta.url);

const extend = getProductSection(
  manifest,
  'extend',
  FALLBACK_EXTEND as unknown as Record<string, unknown>,
) as unknown as ExtendSection;
const branding = getProductSection(manifest, 'branding', {
  colors: FALLBACK_COLORS,
}) as unknown as BrandingSection;
const symbols = getProductSection(
  manifest,
  'symbols',
  FALLBACK_SYMBOLS as unknown as Record<string, unknown>,
) as unknown as SymbolsSection;
const defaults = getProductSection(
  manifest,
  'defaults',
  FALLBACK_DEFAULTS as unknown as Record<string, unknown>,
) as unknown as DefaultsSection;

// Every user-facing name and default comes from product.yaml, so a rebrand is a
// one-file change and a stale literal can't survive a rename.
export const product: MarketplaceProduct = {
  ...manifest,
  extend,
  branding,
  symbols,
  defaults,
  theme: manifest.theme,
};

export function productName() {
  return product.name;
}

export function configFilename() {
  return product.defaults.configFilename;
}

// The project file an extension is published with, named by the build tool that
// reads it.
export function extendConfigFilename() {
  return product.extend.configFilename;
}

// A header-safe, metric-safe, lowercase form of the product name. Renaming the
// product in product.yaml carries through to the user agent, the webhook headers,
// and the Prometheus metric prefix.
export function productSlug() {
  return product.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function brandingColors() {
  const colors = product.branding.colors;
  return {
    primary: colors.primary ?? product.theme.accent ?? FALLBACK_COLORS.primary,
    secondary: colors.secondary ?? product.theme.accentSecondary ?? FALLBACK_COLORS.secondary,
    tertiary: colors.tertiary ?? FALLBACK_COLORS.tertiary,
  };
}

const HEX_COLOR = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;

// styleText only learned hex colors in Node 24.16, and engines allow any 24, so
// the truecolor escape is built here. The gate is styleText's own: ask it to
// color a marker, and stay plain when it comes back untouched.
function colorize(text: any, color: any, stream: any) {
  if (!HEX_COLOR.test(color)) return styleText(color, text, { stream });
  if (!styleText('red', '\u0000', { stream }).includes('\u001b')) return text;
  const digits = color.length === 4 ? color.slice(1).replace(/./g, '$&$&') : color.slice(1);
  const [red, green, blue] = digits.match(/../g).map((part) => parseInt(part, 16));
  return `\u001b[38;2;${red};${green};${blue}m${text}\u001b[39m`;
}

// Paints a product name in three equal bands taken from the brand palette. The
// colors disappear when the stream can't render them, so piped output and CI
// logs stay plain text.
export function brandText(text: any, stream: any = process.stdout) {
  const { primary, secondary, tertiary } = brandingColors();
  const palette = [primary, secondary, tertiary];
  const chars = Array.from(text);
  if (chars.length === 0) return text;

  const bandFor = (index) =>
    Math.min(palette.length - 1, Math.floor((index * palette.length) / chars.length));
  const runs: any[] = [];
  let start = 0;
  for (let index = 1; index <= chars.length; index += 1) {
    if (index === chars.length || bandFor(index) !== bandFor(start)) {
      runs.push(colorize(chars.slice(start, index).join(''), palette[bandFor(start)], stream));
      start = index;
    }
  }
  return runs.join('');
}
