import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  attemptStaleBundleAutoRecovery,
  clearCachesAndReload,
} from '../lib/bundleRecovery';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  reloading: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
    reloading: false,
  };

  static getDerivedStateFromError(error: Error): Partial<State> {
    let readable = error?.message || 'An unexpected application error occurred.';
    try {
      const parsed = JSON.parse(readable);
      if (parsed && typeof parsed.error === 'string') {
        readable = parsed.error;
      }
    } catch {
      // keep raw readable message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application ErrorBoundary caught error:', error, info);
    attemptStaleBundleAutoRecovery(error);
  }

  private handleHardReload = () => {
    this.setState({ reloading: true });
    void clearCachesAndReload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FFFBF2] dark:bg-[#17100C] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-[#C66A32] dark:text-[#D6A437]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="font-display text-base font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                Something went wrong
              </h1>
            </div>
            <p className="text-sm text-[#6B5142] dark:text-[#D4C2AD] leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              disabled={this.state.reloading}
              onClick={this.handleHardReload}
              className="px-4 py-2.5 min-h-[44px] text-xs font-medium bg-[#3B261C] hover:bg-[#2A1A13] disabled:opacity-60 dark:bg-[#D6A437] dark:text-[#17100C] text-[#FFF8E7] rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${this.state.reloading ? 'animate-spin' : ''}`} />
              <span>
                {this.state.reloading
                  ? 'Clearing cache & reloading...'
                  : 'Reload Paanagam Intelligence'}
              </span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

interface ModuleErrorBoundaryProps {
  children: ReactNode;
  moduleLabel: string;
  resetKey: string;
}

interface ModuleErrorBoundaryState {
  hasError: boolean;
  message: string;
  lastResetKey: string;
  reloading: boolean;
}

export class ModuleErrorBoundary extends Component<
  ModuleErrorBoundaryProps,
  ModuleErrorBoundaryState
> {
  state: ModuleErrorBoundaryState = {
    hasError: false,
    message: '',
    lastResetKey: '',
    reloading: false,
  };

  static getDerivedStateFromProps(
    props: ModuleErrorBoundaryProps,
    state: ModuleErrorBoundaryState
  ): Partial<ModuleErrorBoundaryState> | null {
    if (props.resetKey !== state.lastResetKey) {
      return {
        hasError: false,
        message: '',
        lastResetKey: props.resetKey,
        reloading: false,
      };
    }
    return null;
  }

  static getDerivedStateFromError(error: Error): Partial<ModuleErrorBoundaryState> {
    let readable = error?.message || 'An unexpected module rendering error occurred.';
    try {
      const parsed = JSON.parse(readable);
      if (parsed && typeof parsed.error === 'string') {
        readable = parsed.error;
      }
    } catch {
      // keep raw readable message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`ModuleErrorBoundary [${this.props.moduleLabel}] caught error:`, error, info);
    attemptStaleBundleAutoRecovery(error);
  }

  private handleHardReload = () => {
    this.setState({ reloading: true });
    void clearCachesAndReload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-[#221712] p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-[#C66A32] dark:text-[#D6A437]">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h2 className="font-display text-base font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Unable to render {this.props.moduleLabel}
            </h2>
          </div>
          <p className="text-sm text-[#6B5142] dark:text-[#D4C2AD] leading-relaxed">
            {this.state.message}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 min-h-[40px] text-xs font-medium bg-[#3B261C] hover:bg-[#2A1A13] dark:bg-[#D6A437] dark:text-[#17100C] text-[#FFF8E7] rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Module</span>
            </button>
            <button
              type="button"
              disabled={this.state.reloading}
              onClick={this.handleHardReload}
              className="px-4 py-2 min-h-[40px] text-xs font-medium border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFFBF2] dark:hover:bg-[#2B1D16] disabled:opacity-60 rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${this.state.reloading ? 'animate-spin' : ''}`} />
              <span>{this.state.reloading ? 'Clearing Cache...' : 'Clear Cache & Reload'}</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

