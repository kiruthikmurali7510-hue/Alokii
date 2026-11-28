import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import LandingPage from './pages/LandingPage';
import ReportPage from './pages/ReportPage';
import SuccessPage from './pages/SuccessPage';
import { warmUpBackend } from './services/api';
import './App.css';
import './styles/tidy-city.css';

// Public citizen site only. Admin tools live on a separate website.
function App() {
  // Ping the backend as soon as the app loads so it's awake before the user submits
  useEffect(() => {
    warmUpBackend();
  }, []);

  return (
    <BrowserRouter>
      <div className="tc-app">
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/report" element={<ReportPage />} />
          <Route path="/success" element={<SuccessPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}

export default App;
