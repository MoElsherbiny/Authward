// Vite reads `?raw` imports as text.
declare module '*.css?raw' {
  const text: string
  export default text
}

// The part of Vite's `import.meta.glob` the wording test uses.
interface ImportMeta {
  readonly glob: (
    pattern: string,
    options: { eager: true; query: '?raw'; import: 'default' },
  ) => Record<string, string>
}
