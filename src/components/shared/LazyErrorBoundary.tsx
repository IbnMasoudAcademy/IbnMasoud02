import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

interface LazyErrorBoundaryProps {
  children: ReactNode;
  sectionLabel?: string;
  resetKey?: string | number;
  onRetry?: () => void;
}

interface LazyErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  retryTick: number;
}

function detectChunkLoadError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err || '').toLowerCase();
  return (
    msg.includes('dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('chunkloaderror') ||
    msg.includes('importing a module script failed') ||
    msg.includes('failed to fetch')
  );
}

export class LazyErrorBoundary extends Component<LazyErrorBoundaryProps, LazyErrorBoundaryState> {
  state: LazyErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
    retryTick: 0,
  };

  static getDerivedStateFromError(error: unknown): Partial<LazyErrorBoundaryState> {
    return {
      hasError: true,
      isChunkError: detectChunkLoadError(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[LazyErrorBoundary]', this.props.sectionLabel || 'section', error, info.componentStack);
  }

  componentDidUpdate(prevProps: LazyErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false });
    }
  }

  private handleRetry = () => {
    const { isChunkError } = this.state;
    this.setState((prev) => ({
      hasError: false,
      isChunkError: false,
      retryTick: prev.retryTick + 1,
    }));
    this.props.onRetry?.();
    // If the browser held a stale index.html after an OTA/PWA deploy and online, reload once cleanly
    if (isChunkError && typeof navigator !== 'undefined' && navigator.onLine) {
      try {
        const key = 'ims_chunk_reload_ts';
        const last = Number(sessionStorage.getItem(key) || '0');
        if (Date.now() - last > 15_000) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
        }
      } catch {
        // ignore storage restrictions
      }
    }
  };

  render(): ReactNode {
    if (this.state.hasError) {
      const { sectionLabel } = this.props;
      const { isChunkError } = this.state;
      return (
        <Card className="border-[var(--no)]/35 bg-card">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-10 px-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--nobg)] text-[var(--no)]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div className="space-y-1 max-w-sm">
              <h3 className="font-heading text-sm font-bold text-foreground">
                {sectionLabel ? `تعذّر فتح قسم ${sectionLabel}` : 'تعذّر تحميل هذا القسم'}
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {isChunkError
                  ? 'قد يكون الاتصال منقطعاً أو يتوفر إصدار أحدث للتطبيق — اضغط «إعادة المحاولة» لتحميل القسم مجدداً.'
                  : 'حدث خطأ غير متوقع أثناء عرض هذا القسم. اضغط «إعادة المحاولة» للمتابعة.'}
              </p>
            </div>
            <Button type="button" size="sm" onClick={this.handleRetry}>
              <RefreshCw className="h-4 w-4" />
              <span>إعادة المحاولة</span>
            </Button>
          </CardContent>
        </Card>
      );
    }

    return <div key={this.state.retryTick}>{this.props.children}</div>;
  }
}
