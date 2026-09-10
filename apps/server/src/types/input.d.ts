// У пакета `input` нет собственных типов, а нужен он ровно в одном скрипте входа.
declare module 'input' {
  const input: {
    text(message: string): Promise<string>;
    password(message: string): Promise<string>;
    confirm(message: string): Promise<boolean>;
  };
  export default input;
}
