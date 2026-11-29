// What node/textImports.js and the app's bundler make of a text file.
declare module "*?raw" {
  const text: string;
  export default text;
}
