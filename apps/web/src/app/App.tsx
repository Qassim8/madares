import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { StatusPage } from '../pages/StatusPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<StatusPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
