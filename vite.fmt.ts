import type { UserConfig } from 'vite-plus'

export const fmtConfig: UserConfig['fmt'] = {
  arrowParens: 'always',
  bracketSameLine: false,
  bracketSpacing: true,
  endOfLine: 'lf',
  insertFinalNewline: true,
  jsxSingleQuote: false,
  overrides: [
    {
      files: ['leyline/{src,tests}/**/*.ts'],
      options: { printWidth: 100, semi: true, singleQuote: false },
    },
  ],
  printWidth: 128,
  quoteProps: 'as-needed',
  semi: false,
  singleQuote: true,
  sortImports: false,
  sortTailwindcss: {
    attributes: ['className', 'class'],
    functions: ['clsx', 'cn', 'cva', 'twMerge', 'tv'],
  },
  tabWidth: 2,
  trailingComma: 'all',
  useTabs: false,
}
