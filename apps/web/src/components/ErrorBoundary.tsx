import { Component, type ErrorInfo, type ReactNode } from "react";

interface State {
  hasError: boolean;
}

/** 顶层错误边界 (UI-14): 避免渲染异常导致整页白屏, 提供人话提示与一键刷新 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // 已由错误界面兜底, 不向界面暴露堆栈细节
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="app-boot">
          <div className="error-recovery-card" role="alert">
            <h2>页面遇到了一点意外</h2>
            <p className="muted">不用担心，你的应用和数据都安全保存着。刷新一下页面就可以继续。</p>
            <div className="row-gap">
              <button
                type="button"
                className="primary"
                onClick={() => window.location.reload()}
              >
                刷新页面
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => { window.location.href = "/"; }}
              >
                返回首页
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
