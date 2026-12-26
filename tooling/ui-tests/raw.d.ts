/** A file's text, as Vite reads it. */
declare module '*.md?raw' {
  const text: string
  export default text
}
