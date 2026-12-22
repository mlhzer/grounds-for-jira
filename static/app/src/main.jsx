import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import App from './App.jsx';
import './styles.css';

// Follow the light or dark theme the person uses in Jira.
Promise.resolve(view.theme?.enable?.()).catch(() => {});
createRoot(document.getElementById('root')).render(<App />);
