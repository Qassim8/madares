import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorState } from '../components/ui/error-state';
import { t } from '../i18n/t';

interface State {
  failed: boolean;
}

/** حد أخطاء عام: شاشة خطأ مع إعادة المحاولة بدل صفحة بيضاء. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-4">
        <ErrorState
          title={t('common.boundary.title')}
          message={t('common.boundary.description')}
          onRetry={() => this.setState({ failed: false })}
        />
      </main>
    );
  }
}
