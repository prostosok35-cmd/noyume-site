import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Последний рубеж: любая ошибка рендера раньше оставляла пустой чёрный экран
 * без подсказки. Теперь человек видит, что случилось, и может перезагрузить
 * страницу, а ошибка с компонентом уходит в консоль — по ней видно, где искать.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // eslint-disable-next-line no-console
    console.error('Сбой интерфейса:', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="min-h-[60vh] flex items-center justify-center px-4 py-16">
        <div className="w-full max-w-md card p-6 text-center">
          <p className="text-sm uppercase tracking-wider text-graphite-500 mb-2">Сбой</p>
          <h1 className="font-display text-xl font-bold text-white mb-2">
            Интерфейс не смог отрисоваться
          </h1>
          <p className="text-sm text-graphite-400 mb-4">
            Страница не потеряна — перезагрузи её. Если повторяется, пришли текст ниже.
          </p>
          <pre className="text-left text-[11px] leading-relaxed text-red-300/90 bg-graphite-950/80 border border-white/10 rounded-lg p-3 mb-4 max-h-40 overflow-auto whitespace-pre-wrap break-words">
            {error.message || String(error)}
          </pre>
          <div className="flex gap-2 justify-center">
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl text-sm font-semibold bg-yume-500 text-white hover:bg-yume-400 transition-all"
            >
              Перезагрузить
            </button>
            <button
              onClick={() => this.setState({ error: null })}
              className="px-4 py-2 rounded-xl text-sm font-medium border border-white/10 text-graphite-300 hover:text-white hover:border-white/25 transition-all"
            >
              Попробовать снова
            </button>
          </div>
        </div>
      </div>
    );
  }
}
