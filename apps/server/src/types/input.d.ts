// The `input` package ships no types, and only the setup scripts use it.
declare module 'input' {
  const input: {
    text(message: string): Promise<string>;
    password(message: string): Promise<string>;
    confirm(message: string): Promise<boolean>;
  };
  export default input;
}
