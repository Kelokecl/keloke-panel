// src/App.jsx
import React from "react";
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from "react-router-dom";

import { AuthProvider, useAuth } from "./contexts/AuthContext";

import Login from "./components/Login";
import WhatsAppVoice from "./components/whatsapp/WhatsAppVoice";
import MainApp from "./components/MainApp";

import OAuthCallback from "./components/OAuthCallback";
import OAuthTikTokStart from "./components/OAuthTikTokStart";



function PrivateRoute({ children }) {
  const { user, loading } = useAuth();
  const { pathname, search } = useLocation();

  if (loading) {
    return (
      <div
        className="w-full h-screen flex items-center justify-center"
        style={{ backgroundColor: "#f3f6f5" }}
      >
        <div className="text-center">
          <div
            className="animate-spin rounded-full h-12 w-12 border-b-2 mx-auto"
            style={{ borderColor: "#173d31" }}
          />
          <p className="mt-4 text-gray-600">Cargando...</p>
        </div>
      </div>
    );
  }

  return user ? children : <Navigate to="/login" state={pathname === "/whatsapp" ? { returnToInbox: true, message: new URLSearchParams(search).get("m") } : null} replace />;
}

function AppRoutes() {
  const { user } = useAuth();
  const { state } = useLocation();

  return (
    <Routes>
      {/* PUBLICAS */}
      <Route path="/oauth/callback" element={<OAuthCallback />} />
      <Route path="/oauth/tiktok-start" element={<OAuthTikTokStart />} />

      {/* LOGIN */}
      <Route
        path="/login"
        element={user ? <Navigate to={state?.returnToInbox === true ? (/^\d{1,19}$/.test(state.message ?? "") ? `/whatsapp?m=${state.message}` : "/whatsapp") : "/dashboard"} replace /> : <Login />}
      />

      {/* ROOT */}
      <Route
        path="/"
        element={<Navigate to={user ? "/dashboard" : "/login"} replace />}
      />

      {/* TODO lo protegido pasa por MainApp (que contiene Sidebar/Layout) */}
      <Route
        path="/*"
        element={
          <PrivateRoute>
            <><MainApp /><WhatsAppVoice /></>
          </PrivateRoute>
        }
      />
    </Routes>
  );
}

export default function App() {


  return (
    <Router>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </Router>
  );
}
