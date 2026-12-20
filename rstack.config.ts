// Configuration guide: https://rstack.rs/config

import { fileURLToPath } from 'node:url';
import { define } from 'rstack';

define.lint(({ js, ts, globals, reactHooksPlugin }) => [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/data/**',
      'apps/api/prisma/generated/**',
      'apps/api/test-fixtures/*/dist/**',
      'apps/ui/.react-router/**',
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommendedTypeChecked,
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    languageOptions: {
      globals: globals.nodeBuiltin,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      // The API still carries untyped JavaScript-style values and explicit any
      // at its boundaries. Keep the type-aware rules that catch real async and
      // logic mistakes, without demanding a full strict-type sweep first.
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      // Driver interfaces are async by contract even when a driver has no await.
      '@typescript-eslint/require-await': 'off',
      // React event handlers commonly pass async functions to void props.
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false } },
      ],
    },
  },
  {
    files: ['apps/api/**/*.ts'],
    languageOptions: {
      parserOptions: {
        project: ['./apps/api/tsconfig.json'],
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    files: ['apps/ui/**/*.{ts,tsx}'],
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        project: ['./apps/ui/tsconfig.app.json', './apps/ui/tsconfig.node.json'],
      },
    },
  },
  {
    files: ['apps/ui/**/*.{ts,tsx}'],
    ...reactHooksPlugin.configs.recommended,
  },
  {
    // React Router loaders and guards redirect by throwing a Response.
    files: ['apps/ui/src/routes/**/*.{ts,tsx}', 'apps/ui/src/root.tsx'],
    rules: {
      '@typescript-eslint/only-throw-error': 'off',
    },
  },
  {
    files: ['apps/ui/config.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
]);

define.fmt({
  printWidth: 100,
  singleQuote: true,
  semi: true,
  trailingComma: 'all',
  ignorePatterns: [
    'CHANGELOG.md',
    '**/node_modules/**',
    '**/dist/**',
    '**/build/**',
    '**/coverage/**',
    '**/data/**',
    'apps/api/prisma/generated/**',
    'apps/api/test-fixtures/*/dist/**',
    'apps/ui/.react-router/**',
  ],
  overrides: [
    {
      files: ['apps/ui/**'],
      options: {
        endOfLine: 'lf',
        printWidth: 80,
        singleQuote: false,
        semi: false,
        trailingComma: 'es5',
      },
    },
    {
      files: ['apps/ui/**/*.{ts,tsx}'],
      options: {
        plugins: ['prettier-plugin-tailwindcss'],
        tailwindStylesheet: fileURLToPath(new URL('./apps/ui/src/index.css', import.meta.url)),
        tailwindFunctions: ['cn', 'cva'],
      },
    },
  ],
});

define.test({
  projects: ['./apps/api', './apps/ui'],
});
