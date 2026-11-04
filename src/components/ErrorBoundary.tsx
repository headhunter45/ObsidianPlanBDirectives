import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { logCompilerNotice } from '../engine/logger';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    logCompilerNotice('React Render Error', error.message, errorInfo.componentStack);
  }

  public handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="p-4 rounded-lg bg-rose-950/70 border border-rose-800 text-rose-200 text-xs shadow-lg space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-sm text-rose-100">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              <span>{this.props.fallbackTitle || 'Render Error'}</span>
            </div>
            <button
              onClick={this.handleReset}
              className="flex items-center gap-1 px-2 py-1 rounded bg-rose-900/60 hover:bg-rose-800 text-rose-100 text-[11px] transition-colors"
            >
              <RotateCcw className="w-3 h-3" /> Retry
            </button>
          </div>
          <div className="font-mono text-xs bg-slate-950/60 p-2.5 rounded border border-rose-900/50 break-all">
            {this.state.error?.message || 'An unexpected rendering error occurred.'}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

