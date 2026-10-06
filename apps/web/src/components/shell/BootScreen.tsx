import './boot-screen.css';

/** Первая загрузка: пока проверяется сессия, на экране логотип и «печатающий» бот. */
export function BootScreen(): JSX.Element {
  return (
    <main className="boot" aria-busy="true">
      <p className="boot__logo">Match Feed</p>
      <span className="boot__typing" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <p className="sr-only" role="status">
        Загружаю приложение…
      </p>
    </main>
  );
}
