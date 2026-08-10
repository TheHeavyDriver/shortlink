import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { AiProvider } from './AiContext';
import { HomePage } from './pages/HomePage';
import { DetailPage } from './pages/DetailPage';

export default function App() {
  return (
    <AiProvider>
      <BrowserRouter>
        <div className="app">
          <header className="topbar">
            <Link to="/" className="brand">
              <span className="brand-mark" aria-hidden="true">
                ⛓
              </span>
              Shortlink
            </Link>
            <span className="tagline">Campaign URLs, minus the noise</span>
          </header>

          <main className="main">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/links/:id" element={<DetailPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>

          <footer className="footer">Internal marketing tool · single trusted user · runs locally</footer>
        </div>
      </BrowserRouter>
    </AiProvider>
  );
}