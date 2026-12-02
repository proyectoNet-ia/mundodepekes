import React from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faTriangleExclamation, faRotateRight } from '@fortawesome/free-solid-svg-icons';
import { systemLogService } from '../lib/systemLogService';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Error inesperado de renderizado',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    systemLogService.log({
      severity: 'CRITICAL',
      category: 'RUNTIME',
      module: 'ReactErrorBoundary',
      message: error?.message || 'Caída de componente React',
      stack: error?.stack || info?.componentStack || null,
      context: {
        componentStack: info?.componentStack?.slice(0, 1500) || null,
      },
      force: true,
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '2rem',
            background: '#f8fafc',
          }}
        >
          <div
            style={{
              maxWidth: '480px',
              width: '100%',
              background: '#ffffff',
              borderRadius: '16px',
              padding: '2rem',
              border: '1px solid #fecaca',
              boxShadow: '0 10px 25px rgba(0, 0, 0, 0.08)',
              textAlign: 'center',
            }}
          >
            <FontAwesomeIcon
              icon={faTriangleExclamation}
              style={{ fontSize: '2.5rem', color: '#dc2626', marginBottom: '1rem' }}
            />
            <h2 style={{ margin: '0 0 0.5rem', color: '#0f172a' }}>Se detectó un error en pantalla</h2>
            <p style={{ margin: '0 0 1rem', color: '#475569', fontSize: '0.9rem' }}>
              El incidente quedó registrado automáticamente en la bitácora del sistema para revisión técnica.
            </p>
            <div
              style={{
                background: '#fef2f2',
                color: '#991b1b',
                padding: '0.75rem',
                borderRadius: '8px',
                fontSize: '0.8rem',
                fontFamily: 'monospace',
                marginBottom: '1.25rem',
                wordBreak: 'break-word',
              }}
            >
              {this.state.errorMessage}
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.reload()}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
            >
              <FontAwesomeIcon icon={faRotateRight} />
              Recargar Sistema
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
