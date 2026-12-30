// Lint rules for all TypeScript and JavaScript.
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const apps = ['web', 'lender', 'console'];

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/.next/**', '**/.turbo/**', 'build/**', 'apps/api/**', 'docs/**', 'design/**'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      globals: globals.node,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  { files: ['**/*.mjs'], ...tseslint.configs.disableTypeChecked },
  {
    files: ['apps/**/*.{ts,tsx}', 'packages/**/*.{ts,tsx}'],
    rules: {
      // Text that a person typed is never put on a page as HTML, and nothing is run from text.
      'no-eval': 'error',
      'no-new-func': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'Never put HTML on a page from text (docs/architecture/security.md).',
        },
        {
          selector: 'MemberExpression[property.name=/^(innerHTML|outerHTML)$/]',
          message: 'Never put HTML on a page from text (docs/architecture/security.md).',
        },
      ],
    },
  },
  // What an app asks is checked against the contract only when it goes through the client. The pages to sign in are a part of the
  // apps too.
  {
    files: ['apps/**/*.{ts,tsx}', 'packages/account/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    rules: {
      'no-restricted-globals': [
        'error',
        {
          globals: [
            { name: 'fetch', message: 'Ask the API through @credteller/api-client (docs/contracts/README.md).' },
          ],
          checkGlobalObject: true, // window.fetch too
        },
      ],
    },
  },
  // No app may use another app's code: a lender's app must never carry staff screens.
  ...apps.map((app) => ({
    files: [`apps/${app}/**/*.{ts,tsx}`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: apps
            .filter((other) => other !== app)
            .map((other) => ({
              regex: `(^@credteller/${other}(/|$))|(\\.\\./${other}(/|$))|(apps/${other}(/|$))`,
              message: 'An app never uses code of another app. Shared code goes in packages/.',
            })),
        },
      ],
    },
  })),
);
