import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'
import { iconRecipe } from './eslint-rules/icon-recipe.js'
import { moneyFormat } from './eslint-rules/money-format.js'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    plugins: {
      local: { rules: { 'icon-recipe': iconRecipe, 'money-format': moneyFormat } },
    },
    rules: {
      // Receta única de íconos (eslint-rules/icon-recipe.js).
      'local/icon-recipe': 'error',
      // Plata y números en un solo formateador (eslint-rules/money-format.js).
      'local/money-format': 'error',
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]', ignoreRestSiblings: true }],
    },
  },
])
