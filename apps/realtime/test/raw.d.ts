// A file's text, imported as a string (Vite's `?raw`): used to read the server's settings in tests (#44).
declare module "*?raw" {
  const text: string;
  export default text;
}
