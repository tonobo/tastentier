import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportClientError } from './errorReport';
import { useT } from './i18n';
import { shellMsg } from './shell.i18n';

interface Props { children: ReactNode }
interface State { error: Error | null }

/** Shows a page-level error instead of a blank page, and reports it. Reset by key (route). */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    reportClientError('render', error, info.componentStack ?? undefined);
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return <PageError message={this.state.error.message} />;
  }
}

function PageError({ message }: { message: string }) {
  const t = useT(shellMsg);
  return (
    <div className="page narrow" role="alert" data-testid="page-error">
      <h1>{t('pageErrorTitle')}</h1>
      <p>{t('pageErrorText')}</p>
      <pre className="error-detail">{message}</pre>
      <button className="btn primary" onClick={() => window.location.reload()}>{t('reload')}</button>
    </div>
  );
}
