// Copyright (c) 2026 Ajinkya Naik. All rights reserved. See LICENSE.
import React from 'react';
import { createRoot } from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import './index.css';
import App from './App.jsx';
import { registerServiceWorker } from './install.js';
// Vercel Web Analytics: anonymous page-view counts, no cookies. Only reports on the Vercel deployment.
import { Analytics } from '@vercel/analytics/react';

registerServiceWorker();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    <Analytics />
  </React.StrictMode>
);
