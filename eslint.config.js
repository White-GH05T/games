import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      '**/.wrangler/**',
      'packages/db/src/generated/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
      eqeqeq: ['error', 'always'],
    },
  },
  {
    files: [
      '**/*.config.{js,ts}',
      'apps/api/**',
      'apps/game-server/**',
      'packages/db/**',
      'e2e/**',
    ],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // NestJS resolves constructor dependencies from runtime type metadata, so injected
    // classes must be value imports, not `import type`.
    files: ['apps/api/src/**/*.ts'],
    rules: { '@typescript-eslint/consistent-type-imports': 'off' },
  },
  {
    // The simulation must stay pure and deterministic: no engines, frameworks, I/O,
    // timers, wall-clock time or unseeded randomness.
    files: [
      'packages/simulation/src/**/*.ts',
      'packages/game-data/src/**/*.ts',
      'packages/shared/src/**/*.ts',
    ],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@babylonjs/*', 'react', 'react-dom', 'zustand'],
              message: 'Rendering/UI code does not belong in core packages.',
            },
            {
              group: ['colyseus', '@colyseus/*', '@nestjs/*', '@prisma/*', '@frontier/db'],
              message: 'Server code does not belong in core packages.',
            },
            {
              group: ['node:*', 'fs', 'path', 'os', 'crypto', 'worker_threads'],
              message: 'Core packages must run in browsers and Node alike.',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use a seeded Rng stream.' },
        { object: 'Date', property: 'now', message: 'Derive time from the tick.' },
        { object: 'performance', property: 'now', message: 'Derive time from the tick.' },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: "NewExpression[callee.name='Date']", message: 'Derive time from the tick.' },
      ],
      'no-restricted-globals': [
        'error',
        'window',
        'document',
        'self',
        'globalThis',
        'setTimeout',
        'setInterval',
        'requestAnimationFrame',
        'fetch',
        'console',
      ],
    },
  },
);
