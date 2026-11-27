// Files imported `with { type: 'text' }`: their content, which the binary carries.
declare module '*.md' {
  const text: string;
  export default text;
}

declare module '*.sql' {
  const text: string;
  export default text;
}
