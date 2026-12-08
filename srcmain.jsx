12.08 8:44 pm
src/main.jsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
document.documentElement.style.margin = '0';
document.documentElement.style.padding = '0';
document.documentElement.style.backgroundColor = '#070d12';
document.body.style.margin = '0';
document.body.style.padding = '0';
document.body.style.backgroundColor = '#070d12';
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

