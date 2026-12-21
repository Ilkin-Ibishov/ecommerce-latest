import { Component, type ErrorInfo, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n/context";
import { isReactErrorHandled, reportReactError, tryHandleChunkError } from "@/lib/sentry";

interface InnerErrorBoundaryProps {
  children: ReactNode;
  title: string;
  description: string;
  retryLabel: string;
  resetKey?: string | number;
}

interface InnerErrorBoundaryState {
  hasError: boolean;
}

class ErrorBoundaryInner extends Component<InnerErrorBoundaryProps, InnerErrorBoundaryState> {
  state: InnerErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): InnerErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: InnerErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    // An error already reported (the vite:preloadError listener when the reload guard refused) is not sent twice.
    if (isReactErrorHandled(error) || tryHandleChunkError(error)) return;
    reportReactError(error);
  }

  private handleReload = (): void => {
    if (typeof window !== "undefined") {
      window.location.reload();
    } else {
      this.setState({ hasError: false });
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div role="alert" className="flex min-h-[50dvh] items-center justify-center p-6">
        <div className="max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
          <h2 className="text-lg font-semibold text-foreground">{this.props.title}</h2>
          <p className="text-sm text-muted-foreground">{this.props.description}</p>
          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-foreground px-5 text-sm font-medium text-background transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {this.props.retryLabel}
          </button>
        </div>
      </div>
    );
  }
}

export interface AppErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  description?: string;
  retryLabel?: string;
  resetKey?: string | number;
}

export function AppErrorBoundary({ children, title, description, retryLabel, resetKey }: AppErrorBoundaryProps) {
  const { t } = useI18n();
  return (
    <ErrorBoundaryInner
      title={title ?? t("ErrorBoundary.title")}
      description={description ?? t("ErrorBoundary.description")}
      retryLabel={retryLabel ?? t("ErrorBoundary.reload")}
      resetKey={resetKey}
    >
      {children}
    </ErrorBoundaryInner>
  );
}
