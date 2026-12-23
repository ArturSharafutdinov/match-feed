// The `input` package ships no types, and only the login script uses it.
declare module 'input' {
  const input: {
    text(message: string): Promise<string>;
    password(message: string): Promise<string>;
    confirm(message: string): Promise<boolean>;
  };
  export default input;
}
