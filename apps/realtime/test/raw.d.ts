// A file's text, imported as a string (Vite's `?raw`): used to read the server's settings in tests (#44).
declare module "*?raw" {
  const text: string;
  export default text;
}

// #74: several files' text at once (Vite's import.meta.glob), e.g. every workflow.
interface ImportMeta {
  glob(
    pattern: string,
    options: { query: "?raw"; import: "default"; eager: true },
  ): Record<string, string>;
}
